// The only code that reads or writes data/. The app and the MCP server both go through it, from two different processes.
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { demandOf, MAX_PER_COMPANY_AND_ROLE, read as readSkills, sample, type Demand, type Sample } from "./demand.ts";
import { Coverage, type Cover, Expert, gaps, Lesson, Resource, ResourceInput, Roadmap, Skill, Status } from "./schema.ts";
import type { Posting } from "./jobs.ts";
import { AI_MAP, Job, mapDir, mapIds, MapChanges, MapInfo, NewMap } from "./maps.ts";
import { snapshot, trends, type Snapshot, type Trend } from "./market.ts";
import type { People } from "./people.ts";
import { has, MAX_JOBS, NewJob, NewProfile, RoadmapChanges, type Aim, type Mark, type Profile } from "./profiles.ts";
import { MIN_UDEMY_REVIEWS, monthsAgo, refusal, today } from "./rules.ts";
import { MIN_JOB_COMPANIES, MIN_JOB_POSTINGS, plainName, titled } from "./titles.ts";
import { expertFor, look, YOUTUBE, type Evidence } from "./verify.ts";

export class RoadmapError extends Error {}
export const DATA_DIR = process.env.ROADMAP_DATA || fileURLToPath(new URL("../data", import.meta.url));

export type Postings = { collected: string; since: string; boards: number; failed: string[]; list: Sample[] };
export type Proposal = { id: string; name: string; line: string; level: 1 | 2 | 3; terms: string[]; reason: string; quotes: { company: string; url: string; text: string }[]; demand: Demand; found: string; dismissed?: boolean };
/** A job with the postings that are counted for it. `own`: a person added it, and the general map does not have it. */
export type Role = Job & { own: boolean; list: Sample[]; companies: number };
export type Settings = { weekly: boolean; scout: boolean; daily: boolean; offers: boolean; letter: boolean; tried?: string; running?: string };

export const NewSkill = Skill.pick({ name: true, line: true, level: true, terms: true, prereqs: true, lesson: true }).extend({ id: Skill.shape.id.optional() });
export const SkillChanges = Skill.pick({ name: true, line: true, level: true, terms: true, prereqs: true }).partial().extend({ lesson: Lesson.partial().optional() });
/** What a person read on a page that refuses automatic checks: Udemy always, YouTube when it is asked too much. */
/** Udemy shows only a month: "2026-09" is kept as its first day, never as something newer. */
const seenDate = z.string().regex(/^\d{4}-\d\d(-\d\d)?$/, "Use YYYY-MM-DD, or YYYY-MM when the page shows only a month.").transform((d) => (d.length === 7 ? `${d}-01` : d)).pipe(z.iso.date());
export const SeenInBrowser = z.object({
  title: z.string().trim().min(1).max(200), author: z.string().trim().min(1).max(120),
  published: seenDate.optional(), updated: seenDate.optional(),
  reviews: z.number().int().nonnegative().optional(), rating: z.number().min(0).max(5).optional(), expert: z.string().max(60).optional(),
  channel: z.string().max(60).optional().describe("YouTube only: the channel's handle, without the @."),
  views: z.number().int().nonnegative().optional(), minutes: z.number().int().positive().optional(),
});
type Look = (url: string, opts?: { dateSource?: string; signal?: AbortSignal }) => Promise<Evidence>;

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const explain = (e: z.ZodError) => e.issues.slice(0, 6).map((i) => (i.path.length ? `${i.path.join(".")}: ` : "") + i.message).join(" ");
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new RoadmapError(explain(r.error));
  return r.data;
}
export const slug = (name: string) => name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60).replace(/-$/, "");

/** The places that are not in the text of the page. */
export function notOnPage(type: Resource["type"], e: Evidence, covers: Cover[]) {
  if (type === "video" || type === "course" || (e.words ?? 0) < 200) return [];
  const flat = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), body = flat(e.text ?? "");
  return covers.filter((c) => flat(c.where).length < 4 || !body.includes(flat(c.where)));
}

export class Store {
  dir: string;
  private look: Look;
  people?: People;
  private cache = new Map<string, { stamp: string; value: unknown }>();
  constructor(dir = DATA_DIR, deps: { look?: Look; people?: People } = {}) { this.dir = dir; this.look = deps.look ?? look; this.people = deps.people; mkdirSync(dir, { recursive: true }); }

  // Files ------------------------------------------------------------------------------------------------------------
  private file(name: string) { return join(this.dir, `${name}.json`); }
  private load<T>(name: string, empty: T): T {
    const file = this.file(name);
    if (!existsSync(file)) return empty;
    const s = statSync(file), stamp = `${s.mtimeMs}-${s.size}`, hit = this.cache.get(name);
    if (hit?.stamp === stamp) return hit.value as T;
    try {
      const value = JSON.parse(readFileSync(file, "utf8")) as T;
      this.cache.set(name, { stamp, value });
      return value;
    } catch { throw new RoadmapError(`${file} is not valid JSON. Restore it from data/history, or repair it by hand.`); }
  }
  private save(name: string, value: unknown) {
    const file = this.file(name), tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(value, null, name === "postings" ? 0 : 1));
    // On Windows a rename fails while another process has the file open for an instant.
    for (let i = 0; ; i++) try { renameSync(tmp, file); break; } catch (e) { if (i > 40) { rmSync(tmp, { force: true }); throw e; } sleep(25); }
    this.cache.delete(name);
  }
  /** Runs one change while no other process can write. The change always sees the latest data. */
  private locked<T>(change: () => T): T {
    const lock = join(this.dir, "write.lock");
    for (let i = 0; ; i++) {
      try { closeSync(openSync(lock, "wx")); break; } catch (e) {
        if (!["EEXIST", "EPERM", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? "") || i > 400) throw new RoadmapError("The roadmap is busy. Try again.");
        try { if (Date.now() - statSync(lock).mtimeMs > 10_000) rmSync(lock, { force: true }); } catch { /* released meanwhile */ }
        sleep(25);
      }
    }
    try { return change(); } finally { rmSync(lock, { force: true }); }
  }
  private backup(name = "roadmap") {
    const from = this.file(name), dir = join(this.dir, "history");
    if (!existsSync(from)) return;
    mkdirSync(dir, { recursive: true });
    copyFileSync(from, join(dir, `${name}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`));
    for (const old of readdirSync(dir).filter((f) => f.startsWith(`${name}-`)).sort().slice(0, -30)) rmSync(join(dir, old), { force: true });
  }
  private edit<T>(change: (r: Roadmap) => T): T {
    return this.locked(() => {
      const draft = structuredClone(this.roadmap()), result = change(draft);
      const valid = parse(Roadmap, draft);
      this.backup();
      this.save("roadmap", valid);
      return result;
    });
  }

  // Reading ----------------------------------------------------------------------------------------------------------
  info(): MapInfo { const v = this.load<unknown>("map", null); return v ? parse(MapInfo, v) : AI_MAP; }
  jobs(): Job[] { return this.info().jobs; }
  private job(id: string): Job {
    const all = this.jobs(), found = all.find((j) => j.id === id);
    if (!found) throw new RoadmapError(`There is no job "${id}". Jobs: ${all.map((j) => j.id).join(", ")}.`);
    return found;
  }
  /** The postings of this map with such a title. Like the map's own jobs, one company counts for a few of them at most. */
  titled(name: string, titles?: string[]) {
    const fits = titled(name, titles), used = new Map<string, number>();
    const list = this.postings().list.filter((p) => fits(p.title) && (used.set(p.company, (used.get(p.company) ?? 0) + 1), used.get(p.company)! <= MAX_PER_COMPANY_AND_ROLE));
    return { list, companies: used.size };
  }
  /** A job of the map, or one that this person added. */
  role(id: string, profile?: Profile): Role {
    const own = profile?.jobs.find((j) => j.id === id && j.name);
    if (own) return { id, name: own.name!, also: "", titles: own.titles ?? [], own: true, ...this.titled(own.name!, own.titles) };
    const job = this.job(id), list = this.postings().list.filter((p) => p.roles.includes(id));
    return { ...job, own: false, list, companies: new Set(list.map((p) => p.company)).size };
  }
  /** The part of a job's postings that ask for a skill. */
  share(role: Role, skill: string) { return role.own ? role.list.filter((p) => p.skills.includes(skill)).length / Math.max(1, role.list.length) : this.demand(skill)?.byRole[role.id] ?? 0; }
  /** The jobs somebody goes to. One that has left the map is passed over. */
  roles(p: Profile): Role[] { const here = new Set(this.jobs().map((j) => j.id)); return p.jobs.filter((j) => j.name || here.has(j.id)).map((j) => this.role(j.id, p)); }
  roadmap(): Roadmap { return this.load<Roadmap>("roadmap", { lines: [], skills: [] }); }
  experts(): Expert[] { return this.load<Expert[]>("experts", []); }
  postings(): Postings { return this.load<Postings>("postings", { collected: "", since: "", boards: 0, failed: [], list: [] }); }
  proposals(): Proposal[] { return this.load<Proposal[]>("proposals", []); }
  settings(): Settings { return { weekly: true, scout: true, daily: true, offers: true, letter: true, ...this.load<Partial<Settings>>("settings", {}) }; }
  changeSettings(changes: Partial<Settings>) { this.locked(() => this.save("settings", { ...this.settings(), ...changes })); }
  /** The app and a scheduled run are two programs: only one of them may update, and pay for the search, at a time. */
  claimUpdate() {
    this.locked(() => {
      const s = this.settings(), now = new Date().toISOString();
      if (s.running && Date.now() - Date.parse(s.running) < 15 * 60_000) throw new RoadmapError("An update is already running.");
      this.save("settings", { ...s, tried: now, running: now });
    });
  }
  endUpdate() { this.changeSettings({ running: undefined }); }
  skill(id: string): Skill {
    const found = this.roadmap().skills.find((s) => s.id === id);
    if (!found) throw new RoadmapError(`There is no skill "${id}" on the map.`);
    return found;
  }
  private counted: { list: Sample[]; map: Map<string, Demand> } | undefined;
  /** Undefined until the skill has been counted in the postings. */
  demand(id: string): Demand | undefined {
    const { list } = this.postings();
    if (this.counted?.list !== list) this.counted = { list, map: new Map() };
    const known = this.counted!.map;
    if (!known.has(id)) known.set(id, demandOf(id, list));
    return list.length ? known.get(id) : undefined;
  }
  /** The full text of the postings, kept on this computer by the last refresh. */
  private texts(): Posting[] { return this.load<Posting[]>("cache-postings", []); }
  recentPostings(): Posting[] { return this.texts(); }
  countTerms(terms: string[]): Demand | undefined {
    const texts = this.texts();
    return texts.length ? demandOf("x", readSkills(texts, [{ id: "x", terms }])) : undefined;
  }

  // Skills -----------------------------------------------------------------------------------------------------------
  addSkill(input: unknown): Skill {
    const v = parse(NewSkill, input), on = today(), id = v.id ?? slug(v.name);
    const skill = parse(Skill, { ...v, id, resources: [], added: on, updated: on });
    this.edit((r) => {
      if (r.skills.some((s) => s.id === id || s.name.toLowerCase() === v.name.toLowerCase())) throw new RoadmapError(`"${v.name}" is already on the map. Update it instead.`);
      const last = r.skills.findLastIndex((s) => s.line === v.line);
      r.skills.splice(last + 1 || r.skills.length, 0, skill);
    });
    this.recount([id]);
    return skill;
  }
  updateSkill(id: string, input: unknown): Skill {
    const v = parse(SkillChanges, input);
    if (!Object.keys(v).length) throw new RoadmapError("Nothing to change.");
    const updated = this.edit((r) => {
      const i = r.skills.findIndex((s) => s.id === id);
      if (i < 0) throw new RoadmapError(`There is no skill "${id}" on the map.`);
      const { lesson, ...rest } = v;
      const old = r.skills[i], next = { ...old, ...rest, lesson: { ...old.lesson, ...lesson }, updated: today() };
      // A source covers the words of a point, not its number: a point that changed must be covered again.
      if (lesson?.learn) next.resources = old.resources.map((x) => ({ ...x, covers: x.covers?.flatMap((c) => { const point = next.lesson.learn.indexOf(old.lesson.learn[c.point]); return point < 0 ? [] : [{ ...c, point }]; }) }));
      return (r.skills[i] = next);
    });
    if (v.terms) this.recount([id]);
    return updated;
  }
  deleteSkill(id: string): Skill {
    return this.edit((r) => {
      const i = r.skills.findIndex((s) => s.id === id);
      if (i < 0) throw new RoadmapError(`There is no skill "${id}" on the map.`);
      const needed = r.skills.filter((s) => s.prereqs.includes(id)).map((s) => s.id);
      if (needed.length) throw new RoadmapError(`These skills need it first: ${needed.join(", ")}. Change their prerequisites, then delete it.`);
      return r.skills.splice(i, 1)[0];
    });
  }

  // Resources --------------------------------------------------------------------------------------------------------
  /** Opens the page before accepting it. `seen` is only used when the site refuses automatic checks. */
  async check(input: unknown, seenInput?: unknown): Promise<Resource> {
    const { covers, more, ...v } = parse(ResourceInput.extend(Coverage.partial().shape), input), extra = { ...(covers?.length ? { covers } : {}), ...(more ? { more } : {}) }, experts = this.experts(), on = today();
    const e = await this.look(v.url, { dateSource: v.dateSource });
    const blocked = [401, 403, 429, 503].includes(e.status);
    if (blocked && seenInput) {
      const { expert: named, channel, ...facts } = parse(SeenInBrowser, seenInput), seen = { how: "browser" as const, on, dateFrom: "read on the page in a browser", ok: true };
      if (!/(^|\.)udemy\.com$/.test(new URL(v.url).hostname)) {
        // Same rules as an automatic check, applied to what was read.
        const why = refusal({ url: v.url, status: 200, handle: channel, ...facts }, experts);
        if (why) throw new RoadmapError(YOUTUBE.test(new URL(v.url).hostname) && !channel ? "Give the channel's handle as `channel`." : why);
        return parse(Resource, { ...v, ...facts, expert: expertFor({ url: v.url, handle: channel }, experts)!.id, checked: seen, ...extra });
      }
      const expert = experts.find((x) => x.id === named && x.udemy);
      if (!expert) throw new RoadmapError("Say which recognised expert teaches it (`expert`). They must be on the list with their Udemy name.");
      if ((facts.reviews ?? 0) < MIN_UDEMY_REVIEWS) throw new RoadmapError(`A Udemy course needs at least ${MIN_UDEMY_REVIEWS} reviews. This one has ${facts.reviews ?? "no number"}.`);
      if (!facts.updated || facts.updated < monthsAgo(12)) throw new RoadmapError("A Udemy course must have been updated in the last 12 months.");
      return parse(Resource, { ...v, ...facts, expert: expert.id, checked: seen, ...extra });
    }
    const why = refusal(e, experts);
    if (why) throw new RoadmapError(why);
    this.found(v.type, e, covers);
    return parse(Resource, {
      ...v, ...extra, url: v.url, title: e.title!.slice(0, 200), author: e.author?.slice(0, 120), expert: expertFor(e, experts)!.id, published: e.published, updated: e.updated, views: e.views, minutes: e.minutes,
      checked: { on, how: "automatic", dateFrom: e.dateFrom ?? "page", ok: true },
    });
  }
  /** A page must really hold the words given as the place. A video or a course cannot be read this way. */
  private found(type: Resource["type"], e: Evidence, covers: Resource["covers"] = []) {
    const lost = notOnPage(type, e, covers);
    if (lost.length) throw new RoadmapError(`These words are not on the page: ${lost.map((c) => `"${c.where}"`).join(", ")}. Copy a heading or a short phrase exactly.`);
  }
  /** Says what each resource of a skill teaches. Every page is opened and searched for the place given. */
  async setCoverage(id: string, list: { url: string; covers?: Cover[]; more?: boolean }[]): Promise<Skill> {
    const skill = this.skill(id), all = list.map((x) => ({ url: x.url, ...parse(Coverage, x) }));
    for (const x of all) {
      const r = skill.resources.find((y) => y.url === x.url);
      if (!r) throw new RoadmapError(`This skill has no such link: ${x.url}`);
      const late = x.covers.find((c) => c.point >= skill.lesson.learn.length);
      if (late) throw new RoadmapError(`"What to learn" has ${skill.lesson.learn.length} points, from 0 to ${skill.lesson.learn.length - 1}.`);
      if (x.covers.length && r.type !== "video" && r.type !== "course") { const e = await this.look(x.url); if (!e.problem) this.found(r.type, e, x.covers); }
    }
    return this.edit((r) => {
      const s = r.skills.find((y) => y.id === id)!;
      for (const x of all) { const y = s.resources.find((z) => z.url === x.url); if (y) { y.covers = x.covers; y.more = x.more || undefined; } }
      return s;
    });
  }
  /** Skills with a point that no working source teaches. */
  uncovered() { return this.roadmap().skills.map((s) => ({ id: s.id, name: s.name, points: gaps(s) })).filter((s) => s.points.length); }
  async addResource(id: string, input: unknown, seen?: unknown): Promise<Resource> {
    this.skill(id);
    const resource = await this.check(input, seen);
    this.attach(id, resource);
    return resource;
  }
  /** Only for a resource that check() has just accepted. */
  attach(id: string, resource: Resource) {
    this.edit((r) => {
      const skill = r.skills.find((s) => s.id === id);
      if (!skill) throw new RoadmapError(`There is no skill "${id}" on the map.`);
      if (skill.resources.some((x) => x.url === resource.url)) throw new RoadmapError("This link is already there.");
      skill.resources.push(resource);
      skill.updated = today();
    });
  }
  removeResource(id: string, url: string) {
    this.edit((r) => {
      const skill = r.skills.find((s) => s.id === id), i = skill?.resources.findIndex((x) => x.url === url) ?? -1;
      if (!skill || i < 0) throw new RoadmapError("This skill has no such link.");
      skill.resources.splice(i, 1);
      skill.updated = today();
    });
  }
  /** Opens every link again. A link that fails stays on the map, marked, until someone replaces it. */
  async recheck(ids?: string[], onProgress?: (done: number, total: number) => void, signal?: AbortSignal) {
    const experts = this.experts(), found = new Map<string, Partial<Resource>>();
    const todo = this.roadmap().skills.filter((s) => !ids || ids.includes(s.id)).flatMap((s) => s.resources).filter((r, i, all) => (r.checked.how === "automatic" || YOUTUBE.test(new URL(r.url).hostname)) && all.findIndex((x) => x.url === r.url) === i);
    let next = 0, done = 0;
    await Promise.all(Array.from({ length: 10 }, async () => {
      while (next < todo.length) {
        const r = todo[next++], e = await this.look(r.url, { dateSource: r.dateSource, signal });
        // No connection or a temporary refusal says nothing about the link: keep what was known.
        if (e.status !== 0 && ![401, 403, 429, 500, 502, 503].includes(e.status)) {
          const problem = refusal(e, experts);
          found.set(r.url, problem ? { checked: { ...r.checked, on: today(), ok: false, problem: problem.slice(0, 200) } }
            : { title: e.title!.slice(0, 200), published: e.published, updated: e.updated, views: e.views, checked: { on: today(), how: "automatic", dateFrom: e.dateFrom ?? "page", ok: true } });
        }
        onProgress?.(++done, todo.length);
      }
    }));
    if (found.size) this.edit((r) => { for (const s of r.skills) s.resources = s.resources.map((x) => (found.has(x.url) ? { ...x, ...found.get(x.url) } : x)); });
    return { checked: found.size, unreachable: todo.length - found.size, broken: [...found].filter(([, f]) => f.checked && !f.checked.ok).map(([url, f]) => ({ url, problem: f.checked!.problem! })) };
  }
  async addExpert(input: unknown, proof: string): Promise<Expert> {
    const expert = parse(Expert, input), url = parse(z.url({ protocol: /^https$/ }), proof);
    if (expertFor({ url }, [expert])) throw new RoadmapError("The proof must come from somewhere other than the expert's own site.");
    const e = await this.look(url);
    if (e.problem) throw new RoadmapError(`The proof page could not be used. ${e.problem}`);
    this.locked(() => {
      const all = structuredClone(this.experts());
      if (all.some((x) => x.id === expert.id)) throw new RoadmapError(`${expert.name} is already on the list.`);
      this.save("experts", [...all, expert]);
    });
    return expert;
  }

  saveInfo(info: MapInfo) { this.locked(() => { this.backup("map"); this.save("map", parse(MapInfo, info)); }); }
  changeLines(change: (all: Roadmap["lines"]) => Roadmap["lines"]) { this.edit((r) => { r.lines = change(r.lines); }); }
  takeExperts(list: Expert[]) { this.locked(() => { const have = this.experts(), fresh = list.filter((e) => !have.some((x) => x.id === e.id)); if (fresh.length) this.save("experts", [...have, ...fresh]); }); }
  /** Resources that another map has checked already. */
  setResources(id: string, resources: Resource[]): Skill { return this.edit((r) => { const s = r.skills.find((x) => x.id === id)!; s.resources = structuredClone(resources); return s; }); }

  // Demand -----------------------------------------------------------------------------------------------------------
  savePostings(raw: Posting[], info: { boards: number; failed: string[] }) {
    // Always the last six months, so that one count can be compared with another, in January too.
    const since = monthsAgo(6), list = sample(raw, since);
    if (info.failed.length > info.boards * 0.15) throw new RoadmapError(`${info.failed.length} of ${info.boards} job boards did not answer, so the old numbers were kept.`);
    if (list.length < 100) throw new RoadmapError("Too few postings came back, so the old numbers were kept.");
    this.locked(() => {
      this.save("cache-postings", list);
      this.save("postings", { collected: today(), since, ...info, list: readSkills(list, this.roadmap().skills) });
      this.keepCount();
    });
    return list.length;
  }
  private markets() { const dir = join(this.dir, "market"); return existsSync(dir) ? readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort().map((f) => f.slice(0, 10)) : []; }
  private keepCount() {
    const p = this.postings();
    mkdirSync(join(this.dir, "market"), { recursive: true });
    this.save(`market/${p.collected}`, snapshot(p.collected, p.list, this.roadmap().skills));
  }
  /** The numbers on the map become the first count when no count was kept yet. */
  startHistory() { this.locked(() => { const { collected } = this.postings(); if (collected && !this.markets().includes(collected)) this.keepCount(); }); }
  private moved: { stamp: string; map: Map<string, Trend> } | undefined;
  /** What moved since an earlier count, and the dates of the counts. */
  market(): { counts: string[]; trends: Map<string, Trend> } {
    const counts = this.markets(), files = counts.map((d) => this.load<Snapshot | null>(`market/${d}`, null)).filter((x) => x !== null), { skills } = this.roadmap();
    const stamp = JSON.stringify([counts.map((d) => this.cache.get(`market/${d}`)?.stamp), skills.map((s) => [s.id, s.terms])]);
    if (this.moved?.stamp !== stamp) this.moved = { stamp, map: trends(files, skills) };
    return { counts, trends: this.moved.map };
  }
  private recount(ids: string[]) {
    const texts = this.texts();
    if (!texts.length) return;
    this.locked(() => {
      const skills = this.roadmap().skills.filter((s) => ids.includes(s.id)), fresh = new Map(readSkills(texts, skills).map((p) => [p.id, p.skills])), p = structuredClone(this.postings());
      for (const x of p.list) x.skills = [...x.skills.filter((s) => !ids.includes(s)), ...(fresh.get(x.id) ?? [])];
      this.save("postings", p);
    });
  }

  // Profiles ---------------------------------------------------------------------------------------------------------
  // They live in the database, one roadmap for each person on each map. Here they are seen from this map.
  private get folk(): People { if (!this.people) throw new RoadmapError("This program was started without the profiles."); return this.people; }
  profiles(): Promise<Profile[]> { return this.folk.on(this.info().id); }
  /** By id or by name. Without either, the only one on this map. */
  async profile(ref?: string): Promise<Profile> {
    const all = await this.profiles();
    if (!ref && all.length === 1) return all[0];
    const person = await this.folk.find(ref), found = all.find((p) => p.id === person.id);
    if (!found) throw new RoadmapError(`${person.name} has no roadmap on the ${this.info().name} map yet. Start one first.`);
    return found;
  }
  /** Starts a roadmap on this map. The person is created when the name is new. */
  async createProfile(input: unknown): Promise<Profile> {
    const { name, ...v } = parse(NewProfile, input);
    v.jobs.forEach((id) => this.job(id));
    const known = (await this.folk.list()).find((p) => p.name.toLowerCase() === name.toLowerCase());
    const p = await this.folk.start((known ?? (await this.folk.create(name))).id, this.info().id, v);
    return v.jobs.length ? this.changeProfile(p.id, (x) => { x.jobs = [...new Set(v.jobs)].map((id) => ({ id, added: today(), route: null })); return structuredClone(x); }) : p;
  }
  changeProfile<T>(id: string, change: (p: Profile) => T): Promise<T> { return this.folk.change(id, this.info().id, change); }
  updateProfile(id: string, input: unknown): Promise<Profile> {
    const v = parse(RoadmapChanges, input);
    return this.changeProfile(id, (p) => Object.assign(p, v));
  }
  /** The job goes, with its route. What the person knows stays. */
  removeJob(profile: string, id: string) { return this.changeProfile(profile, (p) => { if (!p.jobs.some((j) => j.id === id)) throw new RoadmapError("This job is not in the profile."); p.jobs = p.jobs.filter((j) => j.id !== id); }); }
  async setStatus(profile: string, id: string, status: unknown, from: Mark["from"] = "you"): Promise<Status> {
    const is = parse(Status, status);
    this.skill(id);
    if (is === "proven" && from === "you") throw new RoadmapError("A station turns gold through a reviewed project, not by hand.");
    return this.changeProfile(profile, (p) => {
      if (is === "unmarked") delete p.status[id];
      // "I know it" on a gold station takes nothing away from it.
      else if (!(is === "known" && p.status[id]?.is === "proven")) p.status[id] = { is, on: today(), from };
      return p.status[id]?.is ?? "unmarked";
    });
  }
  /** Marks from the time when there was one progress file and no profiles. */
  importProgress() { return this.folk.importProgress(this.info().id, this.load("progress", null)); }
  /** Opens a page with the same checks as a resource. */
  open(url: string) { return this.look(url); }
  setProposals(change: (all: Proposal[]) => Proposal[]) { this.locked(() => this.save("proposals", change(structuredClone(this.proposals())))); }

  /** Skills a job asks for that this person does not have yet, most asked first, each after what it needs. */
  route(role: string, profile?: Profile, min = 0.12): { skill: Skill; share: number }[] {
    const to = this.role(role, profile);
    return this.ordered((id) => this.share(to, id), profile, min);
  }
  /** The same, for the open offers of a profile: the share is the part of these offers that ask for the skill. */
  offersRoute(profile: Profile): { skill: Skill; share: number }[] {
    const open = profile.offers.filter((o) => o.open);
    if (!open.length) throw new RoadmapError("There is no open offer in this profile yet.");
    return this.ordered((id) => open.filter((o) => o.skills.some((s) => s.id === id)).length / open.length, profile, 1e-9);
  }
  private ordered(share: (id: string) => number, profile: Profile | undefined, min: number) {
    const wanted = this.roadmap().skills.filter((s) => !has(profile, s.id) && share(s.id) >= min);
    return inOrder(wanted.sort((a, b) => a.level - b.level || share(b.id) - share(a.id))).map((skill) => ({ skill, share: share(skill.id) }));
  }
}

/** Keeps the given order, but moves a skill's prerequisites before it. */
export function inOrder(skills: Skill[]): Skill[] {
  const byId = new Map(skills.map((s) => [s.id, s])), out = new Set<Skill>();
  const visit = (s: Skill) => { if (out.has(s)) return; for (const p of s.prereqs) if (byId.has(p)) visit(byId.get(p)!); out.add(s); };
  skills.forEach(visit);
  return [...out];
}

/** New entries replace the ones with the same id, or go to the end. */
const merge = <T extends { id: string }>(all: T[], fresh: T[], gone: Set<string>) => [...all.filter((x) => !gone.has(x.id)).map((x) => fresh.find((y) => y.id === x.id) ?? x), ...fresh.filter((y) => !all.some((x) => x.id === y.id))];

/** Every map on this computer. Each has its own store; nothing goes from one to another. */
export class Atlas {
  root: string;
  private deps: { look?: Look; people?: People };
  private open = new Map<string, Store>();
  private opened: (id: string, store: Store) => void = () => {};
  /** Runs for each store, those open already and those opened later. */
  eachOpen(run: (id: string, store: Store) => void) { this.opened = run; for (const [id, s] of this.open) run(id, s); }
  constructor(root = DATA_DIR, deps: { look?: Look; people?: People } = {}) { this.root = root; this.deps = deps; }
  get people(): People { if (!this.deps.people) throw new RoadmapError("This program was started without the profiles."); return this.deps.people; }
  ids() { return mapIds(this.root); }
  get(id: string = AI_MAP.id): Store {
    const ids = this.ids();
    if (!ids.includes(id)) throw new RoadmapError(`There is no map "${id}". Maps: ${ids.join(", ")}.`);
    if (!this.open.has(id)) { const s = new Store(mapDir(this.root, id), this.deps); this.open.set(id, s); this.opened(id, s); }
    return this.open.get(id)!;
  }
  all() { return this.ids().map((id) => this.get(id)); }
  /** Starts the map of another field: its jobs, its lines and its experts. */
  create(input: unknown): Store {
    const { lines, experts, ...info } = parse(NewMap, input), dir = mapDir(this.root, info.id);
    if (this.ids().includes(info.id) || existsSync(dir)) throw new RoadmapError(`There is already a map "${info.id}".`);
    const known = new Map(this.all().flatMap((s) => s.experts()).map((e) => [e.id, e])), lost = experts.filter((id) => !known.has(id));
    if (lost.length) throw new RoadmapError(`No map has these experts: ${lost.join(", ")}.`);
    if (new Set(lines.map((l) => l.id)).size !== lines.length) throw new RoadmapError("Two lines have the same id.");
    mkdirSync(dir, { recursive: true });
    // roadmap.json comes last: a folder without it is not a map yet.
    for (const [name, value] of [["map", info], ["experts", experts.map((id) => known.get(id))], ["roadmap", { lines, skills: [] }]] as const) writeFileSync(join(dir, `${name}.json`), `${JSON.stringify(value, null, 2)}\n`);
    return this.get(info.id);
  }
  /** Changes the name, the jobs or the lines of a map. New title words count from the next reading of the boards. */
  async change(id: string, input: unknown): Promise<Store> {
    const { lines, removeLines, jobs, removeJobs, ...rest } = parse(MapChanges, input), store = this.get(id), info = store.info(), gone = new Set(removeJobs);
    const about = Object.keys(rest).length > 0 || jobs.length > 0 || gone.size > 0;
    if (about && id === AI_MAP.id) throw new RoadmapError("The name and the jobs of the AI map are fixed in the code. Its lines can change, and a person can add another job to their own roadmap with add_job.");
    const lost = [...gone].filter((x) => !info.jobs.some((j) => j.id === x));
    if (lost.length) throw new RoadmapError(`There is no job "${lost[0]}" on this map.`);
    if (gone.size) { const held = (await store.profiles()).filter((p) => p.jobs.some((j) => gone.has(j.id))); if (held.length) throw new RoadmapError(`${held.map((p) => p.name).join(", ")} still goes to this job. Remove it from the profile first.`); }
    if (about) store.saveInfo({ ...info, ...rest, jobs: merge(info.jobs, jobs, gone) });
    if (lines.length || removeLines.length) store.changeLines((all) => merge(all, lines, new Set(removeLines)));
    return store;
  }
  /** Hidden, not erased: the folder stays, and giving map.json its name back brings the map back. */
  remove(id: string, name: string) {
    const store = this.get(id);
    if (id === AI_MAP.id) throw new RoadmapError("The AI map is the first one: it cannot be deleted.");
    if (name !== store.info().name) throw new RoadmapError(`The name does not match. This map is called "${store.info().name}".`);
    renameSync(join(store.dir, "map.json"), join(store.dir, "map.deleted.json"));
    this.open.delete(id);
  }

  // Jobs of a person ---------------------------------------------------------------------------------------------------
  /** On every map: how many postings carry this title, and if that is enough for the job to belong there. */
  find(name: string, titles?: string[]) {
    return this.all().map((s) => {
      const { list, companies } = s.titled(name, titles), job = s.jobs().find((j) => j.id === name || plainName(j.name) === plainName(name));
      return { map: s.info().id, field: s.info().name, job: job?.id, fits: !!job || (list.length >= MIN_JOB_POSTINGS && companies >= MIN_JOB_COMPANIES), postings: job ? s.role(job.id).list.length : list.length, companies: job ? s.role(job.id).companies : companies, examples: [...new Set((job ? s.role(job.id).list : list).map((p) => p.title))].slice(0, 4) };
    });
  }
  /** The job as a profile keeps it. Refused when the postings of this map do not know it. */
  fit(map: string, input: unknown): Aim {
    const v = parse(NewJob, input), store = this.get(map), all = this.find(v.job, v.titles), here = all.find((x) => x.map === map)!, field = store.info().name;
    if (here.job) return { id: here.job, added: today(), route: null };
    if (!store.postings().list.length) throw new RoadmapError(`The ${field} map has not counted any posting yet, so nothing says what "${v.job}" asks for. Update the map first.`);
    if (!here.fits) {
      const better = all.filter((x) => x.map !== map && x.fits).sort((a, b) => b.postings - a.postings);
      throw new RoadmapError(`"${v.job}" does not fit the ${field} map. ${here.postings ? `Only ${here.postings} of its ${store.postings().list.length} postings, at ${here.companies} ${here.companies === 1 ? "company" : "companies"}, have` : `None of its ${store.postings().list.length} postings has`} this title, and a job needs ${MIN_JOB_POSTINGS} at ${MIN_JOB_COMPANIES} companies. ${better.length ? `It fits the ${better.map((x) => `${x.field} map (${x.postings} postings)`).join(" and the ")}: add it there.` : "No other map has it either. Write the job in English, as postings do. Another field needs a map of its own."}`);
    }
    return { id: `my-${slug(v.job)}`, name: v.job, ...(v.titles?.length ? { titles: v.titles } : {}), added: today(), route: null };
  }
  async addJob(map: string, profile: string, input: unknown): Promise<Aim> {
    const aim = this.fit(map, input);
    return this.get(map).changeProfile(profile, (p) => {
      if (p.jobs.some((j) => j.id === aim.id)) throw new RoadmapError(`${p.name} already goes to this job.`);
      if (p.jobs.length >= MAX_JOBS) throw new RoadmapError(`${MAX_JOBS} jobs is the limit. Remove one first.`);
      p.jobs.push(aim);
      return aim;
    });
  }
  /** Another name, or other title words, for a job that the person added. It must still fit, and its route is made again. */
  async editJob(map: string, profile: string, id: string, input: unknown): Promise<Aim> {
    const old = (await this.get(map).profile(profile)).jobs.find((j) => j.id === id);
    if (!old?.name) throw new RoadmapError("Only a job that was added by its name can be changed. A job of the map follows the market.");
    const v = parse(NewJob.partial(), input), aim = this.fit(map, { job: v.job ?? old.name, titles: v.titles ?? old.titles });
    return this.get(map).changeProfile(profile, (p) => {
      const i = p.jobs.findIndex((j) => j.id === id);
      if (i < 0) throw new RoadmapError("This job is not in the profile.");
      if (aim.id !== id && p.jobs.some((j) => j.id === aim.id)) throw new RoadmapError(`${p.name} already goes to this job.`);
      return (p.jobs[i] = { ...aim, added: old.added });
    });
  }
  /** Python is Python on every map: takes a finished station over, with its sources and the experts behind them. */
  copySkill(from: string, id: string, to: string, line: string): Skill {
    const source = this.get(from), target = this.get(to), s = source.skill(id), have = new Set(target.experts().map((e) => e.id)), here = new Set(target.roadmap().skills.map((x) => x.id));
    target.takeExperts(source.experts().filter((e) => !have.has(e.id) && s.resources.some((r) => r.expert === e.id)));
    target.addSkill({ id, name: s.name, line, level: s.level, terms: s.terms, lesson: s.lesson, prereqs: s.prereqs.filter((p) => here.has(p)) });
    return target.setResources(id, s.resources);
  }
}
