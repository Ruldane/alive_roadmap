// The two neighbour apps: Tremplin (courses and levels) and Resume Studio (offers and CV). Both are reached through their own MCP servers.
// What they answer is data. It is matched to real stations here, and nothing personal changes before the user has said yes.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { skillsIn } from "./demand.ts";
import { hasTerm, prepare, type Prepared } from "./match.ts";
import type { forApps } from "./openings.ts";
import { today } from "./rules.ts";
import type { Skill } from "./schema.ts";
import { has, higher, statusIn, type Marked, type Need, type Offer, type Profile, type Waiting } from "./profiles.ts";
import { RoadmapError, slug, type Store } from "./store.ts";

export type App = "tremplin" | "resume";
export const APP_NAMES: Record<App, string> = { tremplin: "Tremplin", resume: "Resume Studio" };
/** `relayed`: Claude Code carries the messages (relay.ts), so each call takes seconds and a little of the subscription. */
export interface Neighbour { readonly ready: boolean; readonly relayed?: boolean; call(tool: string, args?: Record<string, unknown>): Promise<any> }

const loopback = (host: string) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host);
export class McpNeighbour implements Neighbour {
  private app: App; private url: string; private token: string | undefined;
  // A token with a space or a line break inside is a copying mistake, and could end up quoted in an error.
  constructor(app: App, url: string, token: string | undefined) { this.app = app; this.url = url; this.token = /^[\x21-\x7e]+$/.test(token?.trim() ?? "") ? token!.trim() : undefined; }
  get ready() { return !!this.token; }
  async call(tool: string, args: Record<string, unknown> = {}): Promise<any> {
    const name = APP_NAMES[this.app];
    if (!this.token) throw new RoadmapError(`${name} is not connected. Put its token in the .env file, then restart the app.`);
    const url = URL.parse(this.url);
    if (!url || !/^https?:$/.test(url.protocol) || !loopback(url.hostname)) throw new RoadmapError(`The address of ${name} in .env must be on this computer: http://127.0.0.1 and its port.`);
    const client = new Client({ name: "ai-skills-roadmap", version: "1.0.0" });
    let answer: { content?: { type: string; text?: string }[]; isError?: boolean };
    try {
      // Redirects are refused: the token must not follow one to another address.
      await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${this.token}` }, redirect: "error" } }));
      answer = await client.callTool({ name: tool, arguments: args }) as typeof answer;
    } catch (e) {
      const code = (e as { code?: unknown }).code;
      // The cause can hold the request and its headers: only a plain sentence leaves this file.
      throw new RoadmapError(code === 401 || code === 403 || (e as Error).name === "UnauthorizedError" ? `${name} refused the token in .env. Create a new one there, and check what it is allowed to do.` : `${name} did not answer. Is it running?`);
    } finally { await client.close().catch(() => {}); }
    const text = answer.content?.find((c) => c.type === "text")?.text ?? "";
    return valueOf(name, text.includes(this.token) ? "" : text, !!answer.isError);
  }
}
/** What a tool of the other apps answered: JSON, sometimes inside { ok, data }. */
export function valueOf(name: string, text: string, isError: boolean): any {
  let value: any;
  try { value = JSON.parse(text); } catch { value = undefined; }
  if (isError || value === undefined || value?.ok === false) throw new RoadmapError(`${name} could not do this${text && text.length < 300 ? `: ${untag(text)}` : "."}`);
  return value?.ok === true && "data" in value ? value.data : value;
}
const untag = (s: unknown) => String(s ?? "").replace(/<\/?donnee_non_fiable[^>]*>/g, "").replace(/\s+/g, " ").trim();

// Levels from Tremplin -----------------------------------------------------------------------------------------------
const LEVELS: Record<string, Marked> = { in_progress: "learning", declared: "known", validated: "proven" };
export type Level = { name: string; level: string };
export const sameName = (s: string) => s.normalize("NFKD").toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^a-z0-9+#]+/g, " ").trim().replace(/s$/, "");
/** The one station a skill name points to. Sure only when both have the same name: "Azure" is a search word of the cloud station, but knowing it is not knowing that station. */
export function stationFor(name: string, skills: Skill[]): { skill: string; sure: boolean } | null {
  const wanted = sameName(name), exact = skills.find((s) => sameName(s.name) === wanted);
  if (exact) return { skill: exact.id, sure: true };
  const word = skills.find((s) => s.terms.some((t) => sameName(t.replace(/^=|\*$/g, "")) === wanted));
  if (word) return { skill: word.id, sure: false };
  // What stands in brackets is an example: "MCP server development (APIs, Kubernetes)" is about MCP.
  const within = (text: Prepared) => skills.flatMap((s) => s.terms.filter((t) => hasTerm(text, t)).map((t) => ({ id: s.id, length: t.length }))).sort((a, b) => b.length - a.length)[0];
  const inside = within(prepare(name.replace(/\(.*?\)/g, " "))) ?? within(prepare(name));
  return inside ? { skill: inside.id, sure: false } : null;
}
/** A narrower skill cannot prove a whole station. */
const lower = (level: Marked): Marked => (level === "proven" ? "known" : level);
const raise = (p: Profile, skill: string, level: Marked) => {
  if (!higher(level, statusIn(p, skill))) return false;
  p.status[skill] = { is: level, on: today(), from: "tremplin" };
  p.synced.relay = true;
  return true;
};
/** Applies levels already answered for, and puts the new ones in the waiting list. A mark never goes down.
 * `direct` is true when this app read Tremplin itself. Levels reported by an assistant always wait for the user.
 * `linked`: the person asked for the apps to stay in step, so a skill with the very name of a station fills it at once.
 * Gold is the exception: on an assistant's word alone it always waits. */
export function takeLevels(store: Store, profile: string, levels: Level[], direct = true, linked = false) {
  const { skills } = store.roadmap(), real = new Set(skills.map((s) => s.id));
  return store.changeProfile(profile, (p) => {
    let raised = 0, unknown = 0;
    const waiting: Waiting[] = [], seen = new Set<string>();
    for (const { name: raw, level } of levels) {
      const name = untag(raw).slice(0, 120), is = LEVELS[level];
      if (!name || !is || seen.has(name)) continue;
      seen.add(name);
      const known = p.matches[name];
      if (known && (known.skill === null || real.has(known.skill))) {
        // The same level again changes nothing, so a mark the user took off by hand stays off.
        const level = known.sure ? is : lower(is);
        if (known.skill && known.level !== level && !direct && !(linked && level !== "proven")) { if (higher(level, statusIn(p, known.skill))) waiting.push({ name, skill: known.skill, level, sure: known.sure }); continue; }
        if (known.skill && known.level !== level && raise(p, known.skill, level)) raised++;
        known.level = level;
        continue;
      }
      const found = stationFor(name, skills);
      if (found?.sure && (linked || p.sent?.tremplin?.[found.skill]) && (direct || is !== "proven")) { p.matches[name] = { skill: found.skill, level: is, sure: true }; if (raise(p, found.skill, is)) raised++; continue; }
      if (found) waiting.push({ name, skill: found.skill, level: found.sure ? is : lower(is), sure: found.sure }); else unknown++;
    }
    p.waiting = waiting;
    p.synced.tremplin = today();
    return { raised, waiting: waiting.length, unknown };
  });
}
/** The user's answer: the names listed are right, the others shown on the same screen are not. */
export function answerWaiting(store: Store, profile: string, yes: string[], shown: string[]) {
  return store.changeProfile(profile, (p) => {
    let raised = 0;
    for (const w of p.waiting.filter((x) => shown.includes(x.name))) {
      const ok = yes.includes(w.name);
      p.matches[w.name] = { skill: ok ? w.skill : null, level: w.level, sure: w.sure };
      if (ok && raise(p, w.skill, w.level)) raised++;
    }
    p.waiting = p.waiting.filter((x) => !shown.includes(x.name));
    return { raised };
  });
}
export async function levelsFrom(tremplin: Neighbour): Promise<Level[]> {
  const graph = await tremplin.call("skills_get_graph");
  if (!Array.isArray(graph?.nodes)) throw new RoadmapError("Tremplin answered in a form this app does not know.");
  return graph.nodes.filter((n: any) => n?.level).map((n: any) => ({ name: String(n.name), level: String(n.level) }));
}
/** Skills sent from here carry this tag in Tremplin. */
export const TAG = "skills-map";
/** What the person approved in Tremplin. It stays in the memory there, and the graph does not show it. */
export async function approvedFrom(tremplin: Neighbour): Promise<Level[]> {
  const memory = await tremplin.call("memory_list_items", { kind: "skill", tag: TAG, limit: 200 });
  if (!Array.isArray(memory?.items)) throw new RoadmapError("Tremplin answered in a form this app does not know.");
  return memory.items.filter((i: any) => i?.level && i.status !== "pending").map((i: any) => ({ name: untag(String(i.title)), level: String(i.level) }));
}

// Offers -------------------------------------------------------------------------------------------------------------
export type IncomingOffer = { ref: string; title: string; company: string; url?: string; stage?: string; requirements: { phrase: string; need?: Need["need"] }[] };
/** Resume Studio comes with an example application, and says so in its name. */
const FICTION = /\bfictional\b/i, CLOSED = /reject|declin|withdraw|archiv|closed|ghost/i;
const WEIGHT = { plus: 0, asked: 1, must: 2 };
export function needsIn(requirements: IncomingOffer["requirements"], skills: Skill[], company: string): Need[] {
  const out = new Map<string, Need>();
  for (const r of requirements) {
    const phrase = untag(r.phrase);
    for (const id of skillsIn(phrase, skills, company)) {
      const old = out.get(id), need = r.need ?? "asked";
      if (!old || WEIGHT[need] > WEIGHT[old.need]) out.set(id, { id, need, quote: phrase.length > 180 ? `${phrase.slice(0, 177)}...` : phrase });
    }
  }
  return [...out.values()];
}
/** Adds new offers and refreshes those already there. An offer that is gone from the list stays, as the user left it. */
export function takeOffers(store: Store, profile: string, incoming: IncomingOffer[]) {
  const { skills } = store.roadmap();
  return store.changeProfile(profile, (p) => {
    let added = 0, updated = 0, empty = 0;
    for (const x of incoming) {
      if (p.dropped?.includes(String(x.ref).slice(0, 80)) || FICTION.test(`${x.title} ${x.company}`)) continue;
      const ref = String(x.ref).slice(0, 80), stage = untag(x.stage).slice(0, 40) || undefined, needs = needsIn(x.requirements, skills, untag(x.company)), old = p.offers.find((o) => o.from === "resume-studio" && o.ref === ref);
      if (!needs.length && !old) { empty++; continue; }
      const fresh = { title: untag(x.title).slice(0, 160) || "Untitled job", company: untag(x.company).slice(0, 80), url: /^https:\/\//.test(x.url ?? "") ? x.url!.slice(0, 500) : undefined, stage, ...(needs.length ? { skills: needs } : {}) };
      if (old) { if (old.stage !== stage) old.open = !CLOSED.test(stage ?? ""); Object.assign(old, fresh, { title: old.title, company: fresh.company || old.company, url: fresh.url ?? old.url }); updated++; }
      else { p.offers.unshift({ id: slug(`rs ${ref}`), from: "resume-studio", ref, open: !CLOSED.test(stage ?? ""), added: today(), by: "terms", notOnMap: [], skills: needs, ...fresh }); added++; }
    }
    p.synced.resume = today();
    return { added, updated, empty };
  });
}
/** Removed for good: the next reading of Resume Studio leaves it out. */
export function dropOffer(p: Profile, id: unknown) {
  const o = p.offers.find((x) => x.id === id);
  if (o?.ref) p.dropped = [...new Set([...(p.dropped ?? []), o.ref])];
  p.offers = p.offers.filter((x) => x !== o);
}
export async function candidateOf(resume: Neighbour): Promise<string> {
  const answer = await resume.call("list_candidates"), list = Array.isArray(answer) ? answer : answer?.candidates ?? answer?.items ?? [];
  const ids = list.map((c: any) => c?.id ?? c?.candidateId).filter(Boolean);
  if (ids.length !== 1) throw new RoadmapError(ids.length ? "The Resume Studio token can open several candidates. Give it access to one only." : "The Resume Studio token can open no candidate.");
  return ids[0];
}
export async function offersFrom(resume: Neighbour, onStep: (done: number, total: number) => void = () => {}, skip: (ref: string, stage?: string) => boolean = () => false): Promise<IncomingOffer[]> {
  const candidateId = await candidateOf(resume), answer = await resume.call("list_applications", { candidateId });
  const list: any[] = (Array.isArray(answer) ? answer : answer?.applications ?? answer?.items ?? []).filter((r: any) => !FICTION.test(`${r?.jobTitle} ${r?.company}`) && !skip(String(r?.id ?? r?.applicationId), r?.status)).slice(0, 60), out: IncomingOffer[] = [];
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < list.length) {
      const row = list[next++], ref = row?.id ?? row?.applicationId;
      const full = ref ? await resume.call("get_application", { applicationId: ref }) : null, job = full?.job ?? row?.job ?? {};
      // The posting has every requirement. The application has them only after Resume Studio compared them with the CV.
      const jobId = full?.job?.jobId ?? full?.application?.jobId, posting = jobId ? await resume.call("get_job", { jobId }) : null, text = String(posting?.untrustedPostingText ?? ""), wont = text.split(/what you won.t do/i)[1]?.split(/\n#/)[0] ?? "";
      if (full) out.push({
        ref, title: job.title ?? row.title ?? "", company: job.company ?? row.company ?? "", url: posting?.sourceUrl ?? job.url ?? job.sourceUrl ?? undefined, stage: full.application?.status ?? row.status,
        requirements: (posting?.requirements ?? (full.matches?.items ?? []).map((m: any) => m?.requirement)).filter((r: any) => r?.phrase && ["skill", "responsibility", "experience"].includes(r.type ?? "skill") && !wont.includes(r.phrase)).map((r: any) => ({ phrase: r.phrase, need: /prefer|nice|bonus|optional/i.test(r.priority ?? "") ? "plus" as const : /must|require/i.test(r.priority ?? "") ? "must" as const : "asked" as const })),
      });
      onStep(++done, list.length);
    }
  }));
  return out;
}

// Learn a station in Tremplin ----------------------------------------------------------------------------------------
const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 3).replace(/\s+\S*$/, "")}...`);
/** One station as a one-week course, within the limits of Tremplin's own tools. It arrives there as a draft that the user validates or deletes. */
export function courseFor(skill: Skill, p: Profile | undefined, skills: Skill[], field: string) {
  const { lesson } = skill, first = skill.prereqs.filter((id) => !has(p, id)).flatMap((id) => skills.find((s) => s.id === id)?.name ?? []);
  const read = skill.resources.filter((r) => r.checked.ok).slice(0, 5).map((r) => ({
    title: cut(`${r.type === "video" || r.type === "course" ? "Watch" : "Read"}: ${r.title}`, 120), type: r.type === "video" || r.type === "course" ? "watch" : "read",
    minutes: Math.min(120, Math.max(15, r.minutes ?? (r.type === "course" ? 120 : 45))), done_criterion: cut(`You can say in your own words what it adds. ${r.url}`, 200).endsWith("...") ? "You can say in your own words what it adds." : `You can say in your own words what it adds. ${r.url}`,
  }));
  const tasks = [...read,
    { title: cut(`Practice: ${lesson.example.title}`, 120), type: "practice", minutes: 60, done_criterion: cut(lesson.check[0], 200) },
    { title: cut(`Mini-project: prove ${skill.name}`, 120), type: "project", minutes: 120, done_criterion: `The code is in a public repository, ready for review on the ${field} Skills Map.` },
    { title: cut(`Quiz: ${skill.name}`, 120), type: "quiz", minutes: 20, done_criterion: `Three questions right on the ${field} Skills Map, or in the module's quiz.` }];
  const minutes = tasks.reduce((n, t) => n + t.minutes, 0);
  return {
    goal: { text: cut(`Learn ${skill.name}: ${lesson.summary}`, 500), weekly_hours: Math.min(40, Math.max(p?.hoursPerWeek ?? 1, Math.ceil(minutes / 60 / 0.85))) },
    program: {
      title: cut(`${skill.name}, from the ${field} Skills Map`, 200),
      weeks: [{ theme: cut(skill.name, 120), objective: cut(lesson.summary, 300), deliverable: "A small public project that shows the skill.", modules: [{
        title: cut(skill.name, 120), skills: [cut(skill.name, 120)], prerequisites: first.slice(0, 8).map((x) => cut(x, 120)),
        introduces: lesson.learn.slice(0, 10).map((x) => ({ name: cut(x.split(/[:.(]/)[0].trim().padEnd(2, "."), 120), definition: cut(x.padEnd(3, "."), 300) })),
        official_urls: skill.resources.filter((r) => r.type === "docs" && r.checked.ok).slice(0, 3).map((r) => r.url), tasks,
      }] }],
    },
  };
}
export async function sendCourse(tremplin: Neighbour, course: ReturnType<typeof courseFor>) {
  const goal = await tremplin.call("learning_write_goal", course.goal), id = goal?.id ?? goal?.goal_id ?? goal?.goal?.id;
  if (!id) throw new RoadmapError("Tremplin made the goal but did not say which one, so the course was not added. Look at your goals there.");
  await tremplin.call("program_write_program", { goal_id: id, ...course.program });
}
/** Resume Studio reads the repository itself and proposes facts. They wait for the user there. */
export async function sendProof(resume: Neighbour, repo: string) { await resume.call("import_github_evidence", { candidateId: await candidateOf(resume), url: repo }); }

/** One fresh offer to one app. Resume Studio makes an application of it, with the status "saved": nothing is sent to the employer. */
export async function sendOpening(app: App, to: Neighbour, x: ReturnType<typeof forApps>) {
  if (app === "tremplin") await to.call("postings_add_posting", x.tremplin);
  else await to.call("create_application", { candidateId: await candidateOf(to), ...x.resume });
}

export type Neighbours = Record<App, Neighbour>;
export const neighboursFrom = (env: NodeJS.ProcessEnv): Neighbours => ({
  tremplin: new McpNeighbour("tremplin", env.TREMPLIN_MCP_URL || "http://127.0.0.1:8000/mcp", env.TREMPLIN_TOKEN),
  resume: new McpNeighbour("resume", env.RESUME_STUDIO_MCP_URL || "http://127.0.0.1:3000/api/mcp", env.RESUME_STUDIO_TOKEN),
});
export type { Offer };
