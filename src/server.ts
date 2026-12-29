import { createReadStream, existsSync, watch, type FSWatcher } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Claude, ModelError, type Model } from "./claude.ts";
import { acceptProposal, answer, dismissProposal, explain, firstRoute, followJob, keepOffer, planRoute, quiz, readPosting, scout, startRoadmap, WAYS, type Turn, type Way } from "./coach.ts";
import { Articles } from "./articles.ts";
import { build } from "./build.ts";
import { ClaudeCode, runClaude, type Runner } from "./claudecode.ts";
import { findArticles, findOpenings, log, ownerOf, projectTargets, sum, targets } from "./daily.ts";
import { databaseUrl, Postgres, startDatabase } from "./db.ts";
import { answerWaiting, APP_NAMES, courseFor, dropOffer, levelsFrom, neighboursFrom, offersFrom, sendCourse, sendOpening, sendProof, takeLevels, takeOffers, type App, type Neighbours } from "./links.ts";
import type { readAllBoards } from "./jobs.ts";
import { AI_MAP } from "./maps.ts";
import { forApps, openingGoal, Openings, SOURCES, wants, type Sources } from "./openings.ts";
import { People } from "./people.ts";
import { nextBest, type Profile } from "./profiles.ts";
import { findNeeds, MAX_DOCUMENT, MAX_FILE, MIN_DOCUMENT, projectFromDocument, readFile, tidy } from "./document.ts";
import { projectFromOffer, readOffer } from "./fromoffer.ts";
import { Projects, PROJECTS } from "./projects.ts";
import { Sessions } from "./session.ts";
import { Explanations } from "./teachback.ts";
import { Letters } from "./letter.ts";
import { Looks } from "./look.ts";
import { askMap } from "./askmap.ts";
import { briefFor, readRepo, reviewRepo, type ReadRepo } from "./proof.ts";
import { MAX_AGE_MONTHS, today } from "./rules.ts";
import { Atlas, RoadmapError, type Store } from "./store.ts";
import { neighbours as reach } from "./relay.ts";
import { answerUnanswered, sync, told, unanswered, unsent, type Round } from "./sync.ts";
import { isDue, nextUpdate, update } from "./weekly.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), PUBLIC = join(ROOT, "public");
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const POLICY = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
/** Weekly, plus three days of grace: later than that, the page says that the numbers are old. */
export const STALE_DAYS = 10;

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}
/** A file travels as text, a third longer than it is. */
const LARGE: Record<string, number> = { "/api/document": MAX_FILE * 1.4, "/api/project/from-document": 500_000 };
const turns = (v: unknown): Turn[] => (Array.isArray(v) ? v : []).slice(-8).filter((t): t is Turn => (t?.role === "user" || t?.role === "assistant") && typeof t.content === "string" && t.content.trim() !== "").map((t) => ({ role: t.role, content: t.content.slice(0, 6000) }));
async function readBody(req: IncomingMessage, most = 120_000): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > most) throw new RoadmapError("This is too long."); chunks.push(c); }
  try { const v = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); return v && typeof v === "object" ? v : {}; } catch { throw new RoadmapError("Bad request."); }
}

type Deps = { atlas: Atlas; search?: typeof findArticles; model: Model; hasKey: boolean; cap: number; readBoards?: typeof readAllBoards; neighbours?: Neighbours; repo?: ReadRepo; weekly?: boolean; runner?: Runner; sources?: Sources; withoutKey?: Model };
export function createApp({ atlas, search = findArticles, model, hasKey, cap, readBoards, neighbours = neighboursFrom({}), repo = readRepo, weekly = false, runner = runClaude, sources = SOURCES, withoutKey = new ClaudeCode() }: Deps): Server {
  const listeners = new Set<ServerResponse>();
  const tell = (event: object) => { for (const res of listeners) res.write(`data: ${JSON.stringify(event)}\n\n`); };
  let refreshing: { step: string; done: number; total: number } | null = null;

  // The MCP server writes from another process: watch every open map and tell the pages.
  const watchers: FSWatcher[] = [], timers = new Map<string, NodeJS.Timeout>();
  atlas.eachOpen((id, store) => {
    try { store.startHistory(); } catch (e) { console.error("[history]", e); }
    const w = watch(store.dir, (_, name) => {
      if (!/^(roadmap|postings|proposals|experts|settings|map)\.json$/.test(String(name))) return;
      clearTimeout(timers.get(id));
      timers.set(id, setTimeout(() => tell({ type: "changed", map: id }), 120));
    });
    w.on("error", () => {});
    watchers.push(w);
  });
  atlas.all();
  const articles = new Articles(atlas.people.db), projects = new Projects(atlas), openings = new Openings(atlas.people.db, sources), sessions = new Sessions(projects, articles), explanations = new Explanations(projects), letters = new Letters(projects), looks = new Looks(projects), sending = new Set<number>();
  /** For what works with or without a key: the key when there is one, the subscription otherwise. */
  const helper = hasKey ? model : withoutKey;
  void atlas.people.db.listen((what) => tell({ type: "changed", map: what }));

  /** Without the database the general map still works, and the page says what to do. */
  async function personal(store: Store) {
    try {
      const { skills } = store.roadmap(), [people, worn, everywhere] = await Promise.all([atlas.people.list(), looks.all(), Promise.all(atlas.all().map(async (s) => [s, await s.profiles()] as const))]), all = everywhere.find(([s]) => s === store)?.[1] ?? [];
      // The jobs of a person on every map, for the list at the left: their name, and how far they are.
      const roadmaps = (id: string) => everywhere.flatMap(([s, list]) => { const x = list.find((p) => p.id === id); return x ? [{ map: s.info().id, field: s.info().name, offers: x.offers.length, known: s.roadmap().skills.filter((k) => ["known", "proven"].includes(x.status[k.id]?.is ?? "")).length, jobs: s.roles(x).map((r) => { const stops = x.jobs.find((j) => j.id === r.id)?.route?.stops ?? []; return { id: r.id, name: r.name, all: stops.length, known: stops.filter((k) => ["known", "proven"].includes(x.status[k.skill]?.is ?? "")).length }; }) }] : []; });
      return { people: people.map((p) => ({ ...p, look: worn.get(p.id) ?? { mode: null, lines: {} }, roadmaps: roadmaps(p.id) })), database: null, profiles: all.map((x: Profile) => ({ ...x, best: nextBest(x, skills).slice(0, 12), unsent: [...new Set([...unsent(store, x, "tremplin"), ...unsent(store, x, "resume")].map((s) => s.name))], unanswered: unanswered(store, x).map((s) => s.id), jobs: store.roles(x).map((r) => ({
        ...x.jobs.find((j) => j.id === r.id), name: r.name, also: r.also, own: r.own, postings: r.list.length, companies: r.companies, examples: [...new Set(r.list.map((p) => p.title))].slice(0, 4),
        ...(r.own ? { shares: Object.fromEntries(skills.map((s) => [s.id, store.share(r, s.id)])) } : {}) })) })) };
    } catch (e) { if (!(e instanceof RoadmapError)) throw e; return { people: [], profiles: [], database: e.message }; }
  }
  async function state(store: Store) {
    const mine = await personal(store), { lines, skills } = store.roadmap(), p = store.postings(), experts = new Map(store.experts().map((e) => [e.id, e])), { counts, trends } = store.market(), { weekly, scout, daily, offers, letter } = store.settings(), info = store.info();
    return {
      map: { id: info.id, name: info.name, about: info.about }, maps: atlas.all().map((s) => { const { id, name, about, jobs } = s.info(), list = s.postings().list; return { id, name, about, skills: s.roadmap().skills.length, jobs: jobs.map((j) => ({ id: j.id, name: j.name, postings: list.filter((x) => x.roles.includes(j.id)).length })) }; }),
      lines, roles: info.jobs.map(({ id, name, also }) => ({ id, name, also, postings: p.list.filter((x) => x.roles.includes(id)).length })),
      skills: skills.map((s) => ({ ...s, demand: store.demand(s.id) ?? null, trend: trends.get(s.id) ?? null,
        resources: s.resources.map((r) => ({ ...r, by: experts.get(r.expert)?.name ?? r.author ?? "", standing: experts.get(r.expert)?.why ?? "" })) })),
      postings: { count: p.list.length, companies: new Set(p.list.map((x) => x.company)).size, collected: p.collected, since: p.since, failed: p.failed },
      market: { counts, next: nextUpdate(store), weekly, scout, daily, offers, letter }, ...mine,
      apps: { tremplin: neighbours.tremplin.ready, resume: neighbours.resume.ready, relayed, ...inStep },
      stale: !p.collected || Date.parse(today()) - Date.parse(p.collected) > STALE_DAYS * 86_400_000, maxAge: MAX_AGE_MONTHS,
      proposals: store.proposals().filter((x) => !x.dismissed), refreshing, ai: { ready: hasKey, spent: model.spent, cap },
    };
  }

  async function refresh(stores: Store[]) {
    if (refreshing) throw new RoadmapError("An update is already running.");
    const onStep = (step: string, done: number, total: number) => { refreshing = { step, done, total }; tell({ type: "refresh", ...refreshing }); };
    onStep("Reading job boards", 0, 1);
    try {
      const done = await update(stores, hasKey ? model : null, { readBoards, onStep });
      refreshing = null;
      for (const r of done) tell({ type: "refreshed", ...r });
      return done;
    } catch (e) {
      refreshing = null;
      tell({ type: "refresh-failed", message: e instanceof RoadmapError ? e.message : "The update stopped. Check your internet access." });
      throw e;
    }
  }
  const quietly = (run: Promise<unknown>) => void run.catch((e) => { if (!(e instanceof RoadmapError)) console.error("[refresh]", e); });
  let searching = false;
  const whenDue = () => { if (refreshing) return; const due = atlas.all().filter((s) => isDue(s)); if (due.length) quietly(refresh(due)); 
    // A computer that slept can bring the next hour while the last search is still open.
    if (searching) return;
    searching = true;
    void (async () => {
      // The letters come first: they are short, and wait for nothing but the count.
      for (const p of await atlas.people.list()) if (await letters.due(p.id)) log(atlas.root, `Letter from the market: ${(await letters.write(p.id, helper)).facts.length} skills moved.`);
      for (const r of await search(atlas.all(), articles, { projects })) log(atlas.root, sum(r));
      for (const r of await findOpenings(projects, openings, articles, { run: runner })) log(atlas.root, `${r.label}: ${r.found} fresh offers today.${r.problem ? ` ${r.problem}` : ""}`);
    })().catch((e) => { if (!(e instanceof RoadmapError)) console.error("[daily]", (e as Error).name); }).finally(() => { searching = false; }); };
  // The three apps in step: every five minutes, and a minute after the last mark, so that a few clicks in a row make one round.
  // Through Claude Code each message costs a run, so the rounds are rarer.
  const relayed = !!(neighbours.tremplin.relayed || neighbours.resume.relayed), EVERY = relayed ? 3 * 3_600_000 : 300_000, OFFERS = relayed ? 12 * 3_600_000 : 30 * 60_000;
  const inStep: { at: string | null; news: string; trouble: string[] } = { at: null, news: "", trouble: [] };
  let round: Promise<Round | null> | null = null, offersAt = 0, soon: NodeJS.Timeout | undefined;
  const keepInStep = (asked = false) => (round ??= (async () => {
    const offers = asked || Date.now() - offersAt > OFFERS, r = await sync(atlas, atlas.people, neighbours, { offers });
    if (!r) return null;
    if (offers) offersAt = Date.now();
    const news = told(r), changed = news !== inStep.news;
    Object.assign(inStep, { at: new Date().toISOString(), news, trouble: r.trouble });
    if (changed || asked) { tell({ type: "changed", map: "people" }); log(atlas.root, `In step: ${news}`); }
    return r;
  })().finally(() => { round = null; }));
  const byItself = () => void keepInStep().catch((e) => { if (!(e instanceof RoadmapError)) console.error("[sync]", (e as Error).name); });
  const afterMark = () => { if (!weekly) return; clearTimeout(soon); soon = setTimeout(byItself, 60_000); };
  const clock = weekly ? [setTimeout(whenDue, 4000), setInterval(whenDue, 3_600_000), setTimeout(byItself, 8000), setInterval(byItself, EVERY)] : [];

  return createServer((req, res) => {
    handle(req, res).catch((e) => {
      const known = e instanceof RoadmapError || e instanceof ModelError;
      if (!known && !res.destroyed) console.error("[roadmap]", e);
      if (res.destroyed) return;
      const body = { message: known ? e.message : "Something went wrong.", ...(e instanceof ModelError ? { trouble: e.trouble } : {}) };
      if (!res.headersSent) return json(res, e instanceof RoadmapError ? 400 : e instanceof ModelError ? 502 : 500, body);
      res.end(`\u0000${body.message}`); // a text answer that broke half way: the page shows what follows the NUL as an error
    });
  }).on("close", () => { for (const w of watchers) w.close(); for (const t of [...timers.values(), ...clock, soon]) clearTimeout(t); });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    // Only this computer, only this page: another website must not be able to change data or spend money.
    const host = req.headers.host ?? "";
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return json(res, 403, { message: "Forbidden." });
    const { pathname: path, searchParams } = new URL(req.url ?? "/", `http://${host}`), post = req.method === "POST";
    if (path.startsWith("/api/")) {
      const site = req.headers["sec-fetch-site"], origin = req.headers.origin;
      const foreign = (site && site !== "same-origin" && site !== "none") || (origin ? origin !== `http://${host}` : post);
      if (foreign || (post && !/^application\/json\b/.test(req.headers["content-type"] ?? ""))) return json(res, 403, { message: "Forbidden." });
    }
    if (!post && req.method !== "GET") return json(res, 405, { message: "Not allowed." });

    if (!post) {
      const store = path.startsWith("/api/") && path !== "/api/events" ? atlas.get(searchParams.get("map") ?? AI_MAP.id) : atlas.get();
      if (path === "/api/state") return json(res, 200, await state(store));
      // Projects and fresh offers belong to a person, and to no map.
      if (path === "/api/projects") return json(res, 200, await projects.views((await atlas.people.find(searchParams.get("profile") || "?")).id));
      if (path === "/api/sessions") return json(res, 200, await sessions.view((await atlas.people.find(searchParams.get("profile") || "?")).id));
      if (path === "/api/letters") return json(res, 200, await letters.view((await atlas.people.find(searchParams.get("profile") || "?")).id));
      if (path === "/api/explanations") return json(res, 200, await explanations.list((await atlas.people.find(searchParams.get("profile") || "?")).id, searchParams.get("station") ?? ""));
      if (path === "/api/offer/asks") { const { text: _, ...o } = await readOffer(atlas, openings, (await atlas.people.find(searchParams.get("profile") || "?")).id, searchParams.get("offer") ?? ""); return json(res, 200, o); }
      if (path === "/api/openings") {
        const { id } = await atlas.people.find(searchParams.get("profile") || "?"), jobs = await wants(atlas, projects, id), seen = new Map((await Promise.all([...new Set(jobs.map((w) => w.map))].map(async (m) => (await articles.searches(m)).map((x) => [`${m}|${x.goal}`, x] as const)))).flat());
        return json(res, 200, { list: await openings.list(id), sending: [...sending], jobs: jobs.map((w) => ({ map: w.map, job: w.job, name: w.name, search: seen.get(`${w.map}|${openingGoal(id, w.job)}`) ?? null })) });
      }
      if (path === "/api/articles") {
        const person = searchParams.get("profile") || undefined, goals = searchParams.getAll("goal").slice(0, 40), mine = (g: string) => !ownerOf(g) || ownerOf(g) === person;
        // A project, or a job somebody added, is private: its list opens only with that profile.
        if (!goals.every(mine)) return json(res, 403, { message: "This list belongs to another profile." });
        const own = goals.length > 0 && goals.every((g) => g.startsWith("project:")), id = own ? PROJECTS : store.info().id, [list, searches, all] = await Promise.all([articles.list(id, { person, goals }), articles.searches(id), own ? projectTargets(projects) : targets(store)]);
        // The stations an article teaches, by their names: the page may have another map open.
        const names = new Map(own ? (await projects.list(person)).flatMap((p) => p.stations.map((s) => [s.id, s.name] as const)) : store.roadmap().skills.map((s) => [s.id, s.name] as const));
        return json(res, 200, { list: list.map((a) => ({ ...a, map: id, teaches: a.skills.flatMap((s) => (names.has(s) ? [{ id: s, name: names.get(s) }] : [])) })), searches: searches.filter((s) => (goals.length ? goals.includes(s.goal) : !ownerOf(s.goal))), goals: all.filter((t) => mine(t.goal)).map(({ goal, label }) => ({ goal, label })) });
      }
      const m = path.match(/^\/api\/skills\/([a-z0-9-]+)\/postings$/);
      if (m) {
        const role = searchParams.get("job"), all = role ? store.role(role, searchParams.get("profile") ? await store.profile(searchParams.get("profile")!) : undefined).list : store.postings().list;
        return json(res, 200, { list: all.filter((p) => p.skills.includes(m[1])).map(({ company, title, url, posted }) => ({ company, title, url, posted })) });
      }
      if (path === "/api/events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        res.write(": hello\n\n");
        listeners.add(res);
        const beat = setInterval(() => res.write(": still here\n\n"), 20_000);
        res.on("close", () => { clearInterval(beat); listeners.delete(res); });
        return;
      }
      const file = normalize(join(PUBLIC, path === "/" ? "index.html" : decodeURIComponent(path)));
      if (path.startsWith("/api/") || !file.startsWith(PUBLIC + sep) || !TYPES[extname(file)] || !existsSync(file)) return json(res, 404, { message: "Not found." });
      res.writeHead(200, { "content-type": TYPES[extname(file)], "content-security-policy": POLICY, "cache-control": file.endsWith(".woff2") ? "max-age=604800" : "no-cache", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" });
      createReadStream(file).pipe(res);
      return;
    }

    const body = await readBody(req, LARGE[path]), stop = new AbortController();
    res.on("close", () => { if (!res.writableFinished) stop.abort(); });
    // The page says which map and which profile each request is for: nothing here remembers a "current" one.
    const store = atlas.get(str(body.map) === PROJECTS ? AI_MAP.id : str(body.map) || AI_MAP.id), field = store.info().name, who = async () => { if (!body.profile) throw new RoadmapError("Open a profile first: the general map holds no personal marks."); return (await store.profile(str(body.profile))).id; };
    const human = async () => (await atlas.people.find(str(body.profile) || "?")).id;
    const app = (id: App) => { if (!neighbours[id].ready) throw new RoadmapError(`${APP_NAMES[id]} is not connected. Put its token in the .env file, then restart the app.`); return neighbours[id]; };
    const signal = stop.signal, need = () => { if (!hasKey) throw new ModelError("key"); };
    const stream = async (run: (onText: (t: string) => void) => Promise<string>) => {
      const onText = (t: string) => { if (!res.headersSent) res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }); res.write(t); };
      await run(onText);
      res.end();
    };
    switch (path) {
      // Profiles
      case "/api/profile/new": return json(res, 200, { id: (await startRoadmap(atlas, store.info().id, { name: body.name, jobs: body.jobs, hoursPerWeek: body.hoursPerWeek })).id });
      case "/api/profile/edit": await store.updateProfile(await who(), body.changes); return json(res, 200, {});
      case "/api/person/rename": { const name = str(body.name, 40).trim(); if (!name) throw new RoadmapError("Give the profile a name."); await atlas.people.rename((await atlas.people.find(str(body.profile))).id, name); return json(res, 200, {}); }
      case "/api/person/delete": {
        const p = await atlas.people.find(str(body.profile) || "?");
        if (str(body.confirm).trim() !== p.name) throw new RoadmapError(`Type the name of the profile, "${p.name}", to delete it.`);
        await atlas.people.remove(p.id);
        return json(res, 200, {});
      }
      // Jobs
      case "/api/job/find": { const name = str(body.name, 60).trim(); if (name.length < 2) throw new RoadmapError("Write the name of a job."); const all = atlas.find(name); return json(res, 200, { here: all.find((x) => x.map === store.info().id), elsewhere: all.filter((x) => x.map !== store.info().id && x.fits) }); }
      case "/api/job/add": {
        const id = await who(), jobs = Array.isArray(body.jobs) ? body.jobs.filter((x): x is string => typeof x === "string").slice(0, 20) : [], added: string[] = [];
        if (!jobs.length) throw new RoadmapError("Choose a job first.");
        for (const job of jobs) atlas.fit(store.info().id, { job });
        for (const job of jobs) added.push((await followJob(atlas, store.info().id, id, { job })).id);
        return json(res, 200, { added });
      }
      case "/api/job/edit": { const id = await who(), aim = await atlas.editJob(store.info().id, id, str(body.id), { job: body.name }); await firstRoute(store, id, aim.id); return json(res, 200, { id: aim.id }); }
      case "/api/job/remove": await store.removeJob(await who(), str(body.id)); return json(res, 200, {});
      // Projects
      case "/api/project/new": {
        // Somebody who has no profile yet gives a name with their first project.
        const person = body.profile ? await human() : (await atlas.people.create(str(body.person, 40).trim() || "Me")).id, p = await projects.create(person, { description: body.description, ...(body.name ? { name: body.name } : {}), ...(body.hoursPerWeek ? { hoursPerWeek: body.hoursPerWeek } : {}) });
        await build(projects, person, p.id, { model: hasKey ? model : null, run: runner });
        return json(res, 200, { profile: person, id: p.id });
      }
      case "/api/project/from-offer": {
        const p = await projectFromOffer(projects, openings, await human(), { offer: body.offer, asks: body.asks, weeks: body.weeks, hoursPerWeek: body.hoursPerWeek, idea: body.idea });
        await build(projects, p.person, p.id, { model: hasKey ? model : null, run: runner });
        return json(res, 200, { id: p.id });
      }
      case "/api/document": {
        const file = typeof body.file === "string" ? await readFile(str(body.name), Buffer.from(body.file, "base64")) : { text: tidy(typeof body.text === "string" ? body.text : "").slice(0, MAX_DOCUMENT), cut: false };
        if (file.text.length < MIN_DOCUMENT) throw new RoadmapError("Paste the whole document, not only its title.");
        return json(res, 200, { ...await findNeeds(helper, file.text, signal), text: file.text, cut: file.cut });
      }
      case "/api/project/from-document": {
        const { title, brief, text, needs, weeks, hoursPerWeek } = body, p = await projectFromDocument(projects, await human(), { title, brief, text, needs, hoursPerWeek, ...(weeks ? { weeks } : {}) });
        await build(projects, p.person, p.id, { model: hasKey ? model : null, run: runner });
        return json(res, 200, { id: p.id });
      }
      case "/api/project/build": await build(projects, await human(), str(body.id), { model: hasKey ? model : null, run: runner, ...(body.station ? { station: str(body.station) } : {}) }); return json(res, 202, {});
      case "/api/project/edit": await projects.edit(await human(), str(body.id), body.changes); return json(res, 200, {});
      case "/api/project/delete": { const id = await human(), p = await projects.get(id, str(body.id)); await projects.remove(id, p.id, p.name); return json(res, 200, {}); }
      case "/api/project/status": { const status = await projects.mark(await human(), str(body.id), str(body.station), body.status); afterMark(); return json(res, 200, { status }); }
      case "/api/project/station/remove": await projects.removeStation(await human(), str(body.id), str(body.station)); return json(res, 200, {});
      case "/api/project/link": return json(res, 200, await projects.link(await human(), str(body.id), str(body.station), { url: str(body.url, 500), note: str(body.note) }, "you"));
      case "/api/project/unlink": await projects.unlink(await human(), str(body.id), str(body.station), str(body.url, 600)); return json(res, 200, {});
      // The session of the day
      case "/api/session/plan": return json(res, 200, { id: (await sessions.plan(await human(), { minutes: body.minutes }, { model: hasKey ? model : null, other: body.other === true, signal })).id });
      case "/api/session/step": await sessions.mark(await human(), Number(body.id), Number(body.step), body.done === true); return json(res, 200, {});
      // Fresh offers
      case "/api/openings/find": {
        const person = await human(), at = { map: str(body.map) || undefined, job: str(body.job) || undefined };
        if (!(await wants(atlas, projects, person)).some((w) => (!at.map || w.map === at.map) && (!at.job || w.job === at.job))) throw new RoadmapError("Add a job first: offers are looked for job by job.");
        void findOpenings(projects, openings, articles, { run: runner, again: true, person, ...at }).catch((e) => { if (!(e instanceof RoadmapError)) console.error("[openings]", (e as Error).name); });
        return json(res, 202, {});
      }
      case "/api/opening/hide": await openings.hide(await human(), Number(body.id)); return json(res, 200, {});
      case "/api/opening/send": {
        const person = await human(), o = await openings.get(person, Number(body.id)), done: Record<string, string> = {}, x = forApps(o);
        if (sending.has(o.id)) throw new RoadmapError("This offer is already on its way.");
        sending.add(o.id);
        try {
          for (const id of ["tremplin", "resume"] as const) {
            if (o.sent[id]) continue;
            try { await sendOpening(id, app(id), x); await openings.sent(person, o.id, id); } catch (e) { if (!(e instanceof RoadmapError)) throw e; done[id] = e.message; }
          }
        } finally { sending.delete(o.id); }
        return json(res, 200, { problems: done });
      }
      // Articles
      case "/api/article/read": await articles.mark((await atlas.people.find(str(body.profile) || "?")).id, Number(body.id), body.read === true); return json(res, 200, {});
      case "/api/articles/find": {
        const asked = Array.isArray(body.goals) ? body.goals.filter((g): g is string => typeof g === "string").slice(0, 40) : [];
        const stores = asked.length ? atlas.all() : [store], list = [...(await Promise.all(stores.map(targets))).flat(), ...await projectTargets(projects)].filter((t) => (asked.length ? asked.includes(t.goal) : true) && (!ownerOf(t.goal) || ownerOf(t.goal) === body.profile)), goal = list.map((t) => t.goal);
        if (!list.length) throw new RoadmapError("There is nothing to look for yet. Create a profile with a job or a project first.");
        void search(stores, articles, { again: true, goal, projects }).catch((e) => console.error("[articles]", (e as Error).name));
        return json(res, 202, {});
      }
      case "/api/status": { const status = await store.setStatus(await who(), str(body.id), body.status); afterMark(); return json(res, 200, { status }); }
      case "/api/route": {
        const hours = Math.round(Number(body.hoursPerWeek));
        if (!(hours >= 1 && hours <= 80)) throw new RoadmapError("Give between 1 and 80 hours a week.");
        return json(res, 200, await planRoute(hasKey && body.ai !== false ? model : null, store, await who(), { from: body.from === "offers" ? "offers" : "job", ...(body.job ? { job: str(body.job) } : {}), hoursPerWeek: hours, ...(typeof body.about === "string" ? { about: str(body.about, 1500) } : {}) }, signal));
      }
      case "/api/offers/route/clear": await store.changeProfile(await who(), (p) => { p.offersRoute = null; }); return json(res, 200, {});
      // Offers
      case "/api/posting": {
        const p = body.profile ? await store.profile(await who()) : undefined, reading = await readPosting(hasKey ? model : null, store, str(body.text, 40_000), p, signal);
        return json(res, 200, { ...reading, ...(p ? { offer: (await keepOffer(store, p.id, reading, { title: str(body.title, 160), company: str(body.company, 80) })).id } : {}) });
      }
      case "/api/offer": {
        await store.changeProfile(await who(), (p) => {
          const o = p.offers.find((x) => x.id === body.id);
          if (!o) throw new RoadmapError("This offer is no longer in the profile.");
          if (body.remove === true) dropOffer(p, o.id); else o.open = body.open === true;
        });
        return json(res, 200, {});
      }
      // The neighbour apps. Linked, they stay in step by themselves; otherwise each reading and each writing asks for a click.
      case "/api/link": await atlas.people.link(await who(), body.on === true); if (body.on === true && weekly) byItself(); return json(res, 200, {});
      case "/api/sync/answer": await answerUnanswered(atlas, await who(), store, str(body.id), body.again === true); if (body.again === true) afterMark(); return json(res, 200, {});
      case "/api/sync": {
        if (!(await atlas.people.find(await who())).linked) throw new RoadmapError("Turn on \"Keep the three apps in step\" for this profile first.");
        if (!neighbours.tremplin.ready && !neighbours.resume.ready) app("tremplin");
        const r = await keepInStep(true);
        return json(res, 200, { news: r ? told(r) : "There was nothing to do.", ...r });
      }
      case "/api/tremplin/levels": { const id = await who(); return json(res, 200, await takeLevels(store, id, await levelsFrom(app("tremplin")))); }
      case "/api/levels/answer": { const names = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []); return json(res, 200, await answerWaiting(store, await who(), names(body.yes), names(body.shown))); }
      case "/api/tremplin/course": { const p = await store.profile(await who()), { skills } = store.roadmap(); await sendCourse(app("tremplin"), courseFor(store.skill(str(body.id)), p, skills, field)); return json(res, 200, {}); }
      case "/api/resume/offers": { const id = await who(); return json(res, 200, await takeOffers(store, id, await offersFrom(app("resume")))); }
      case "/api/resume/proof": {
        const id = await who(), skill = str(body.id), review = (await store.profile(id)).proofs[skill]?.review;
        if (!review?.passed) throw new RoadmapError("Only a project that passed its review can go to Resume Studio.");
        await sendProof(app("resume"), review.repo);
        await store.changeProfile(id, (p) => { if (p.proofs[skill]) p.proofs[skill].sent = today(); });
        return json(res, 200, {});
      }
      // Proof
      case "/api/proof/brief": return json(res, 200, await briefFor(store, hasKey ? model : null, await who(), str(body.id), body.again === true, signal));
      case "/api/proof/review": need(); return json(res, 200, await reviewRepo(store, model, await who(), str(body.id), str(body.repo, 300), repo, (step) => tell({ type: "reviewing", id: body.id, step }), signal));
      // The general map
      case "/api/refresh": quietly(refresh([store])); return json(res, 202, {});
      case "/api/settings": store.changeSettings({ ...(typeof body.weekly === "boolean" ? { weekly: body.weekly } : {}), ...(typeof body.scout === "boolean" ? { scout: body.scout } : {}), ...(typeof body.daily === "boolean" ? { daily: body.daily } : {}), ...(typeof body.offers === "boolean" ? { offers: body.offers } : {}), ...(typeof body.letter === "boolean" ? { letter: body.letter } : {}) }); return json(res, 200, {});
      case "/api/explain": {
        need();
        const way = str(body.way) as Way;
        if (!Object.hasOwn(WAYS, way)) throw new RoadmapError("Unknown way to explain.");
        return stream((onText) => explain(model, field, store.skill(str(body.id)), way, onText, signal));
      }
      case "/api/ask": {
        need();
        const question = str(body.question, 2000).trim();
        if (!question) throw new RoadmapError("Write a question first.");
        const history = turns(body.history);
        return stream((onText) => answer(model, field, store.skill(str(body.id)), history[0]?.role === "assistant" ? history.slice(1) : history, question, onText, signal));
      }
      case "/api/look": { const { mode, lines, reset } = body; return json(res, 200, (await looks.change(await human(), { mode, lines, reset })).look); }
      case "/api/letter": return json(res, 200, { id: (await letters.write(await human(), helper, signal)).id });
      case "/api/question": return json(res, 200, await askMap({ projects, openings, sessions, letters }, helper, await human(), body.question, turns(body.history), signal));
      case "/api/explanation": return json(res, 200, await explanations.read(helper, body.profile ? await human() : null, str(body.station), str(body.text, 7000), signal));
      case "/api/quiz": need(); return json(res, 200, await quiz(model, store.skill(str(body.id)), signal));
      case "/api/scout": need(); return json(res, 200, { found: (await scout(model, store, signal)).length });
      case "/api/proposal": {
        if (body.accept !== true) { dismissProposal(store, str(body.id)); return json(res, 200, {}); }
        need();
        return json(res, 200, await acceptProposal(model, store, str(body.id), (step) => tell({ type: "adding", id: body.id, step })));
      }
      default: return json(res, 404, { message: "Not found." });
    }
  }
}

if (import.meta.main) {
  const port = Number(process.env.PORT) || 4322, cap = Number(process.env.MAX_SPEND_USD) || 3, key = process.env.ANTHROPIC_API_KEY?.trim() || undefined;
  const db = new Postgres(databaseUrl(process.env)), atlas = new Atlas(undefined, { people: new People(db) });
  const answers = () => db.query("select 1").then(() => true, () => false);
  if (!(await answers())) { console.log("Starting the profile database in Docker..."); await startDatabase(); if (!(await answers())) console.log("The database is not running. The general map works; for the profiles, open Docker Desktop and run: docker compose up -d"); }
  if (await answers()) await atlas.get().importProgress();
  const server = createApp({ atlas, model: new Claude(key, cap), hasKey: !!key, cap, neighbours: reach(process.env), weekly: true });
  server.on("error", (e: NodeJS.ErrnoException) => {
    console.error(e.code === "EADDRINUSE" ? `Port ${port} is taken. The roadmap may already be open at http://localhost:${port}, or set PORT in .env.` : e);
    process.exit(1);
  });
  server.listen(port, "127.0.0.1", () => console.log(`The roadmap is open at http://localhost:${port}${key ? ` (AI features on, spending cap $${cap})` : " (AI features off: no key in .env)"}`));
}
