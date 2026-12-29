// A roadmap for anything: learning to cook, a tool for a company, an application on Kubernetes. Each project has a small metro map of its own.
// A station that a field map already has is taken from there, with its lesson, its sources and what the person knows. The others carry their own.
import { z } from "zod";
import type { Query, Row } from "./db.ts";
import { higher, statusIn, type Marked, type Need, type Profile } from "./profiles.ts";
import { today } from "./rules.ts";
import { Lesson, Status } from "./schema.ts";
import { parse, RoadmapError, slug, type Atlas, type Store } from "./store.ts";
import { YOUTUBE } from "./verify.ts";

export const MAX_PROJECTS = 40, MAX_LINKS = 8;
/** Projects belong to no field: their articles and searches are kept under this name. */
export const PROJECTS = "projects";
export const NewProject = z.object({
  name: z.string().trim().min(2, "Give the project a name.").max(60).optional().describe("A short name. Left out, Claude finds one."),
  description: z.string().trim().min(15, "Say a little more: what do you want to learn or build?").max(4000).describe("What the person wants to learn or build, in their own words."),
  hoursPerWeek: z.number().int().min(1, "Give between 1 and 80 hours a week.").max(80, "Give between 1 and 80 hours a week.").default(8),
});
const StationLesson = Lesson.omit({ why: true });
const text = (max: number) => z.string().trim().min(1).max(max);
export const NewStation = z.object({
  name: text(60), line: text(40).describe("Id of its line."),
  needs: z.array(text(60)).max(6).default([]).describe("Names or ids of the stations of this project that come before it."),
  hours: z.number().int().min(1).max(80).describe("Realistic hours to reach the level this project needs."),
  why: text(300).describe("One sentence: what it is for in this project."),
  from: z.string().regex(/^[a-z0-9-]+\/[a-z0-9-]+$/).optional().describe("Only when a field map has this very station: \"map/skill\", such as \"ai/kubernetes\". Its lesson and sources are used, so leave `lesson` out."),
  lesson: StationLesson.optional().describe("Needed without `from`."),
  proves: z.array(z.string().max(120)).max(12).optional().describe("Only in a project made from an offer or a document: ids of what it asks for and that the result of this station shows or respects. Only on a station where something is made, so never with `from`."),
});
export const Drawing = z.object({
  name: text(60).optional().describe("A short name for the project, when it has none."),
  summary: text(700).describe("Two or three sentences to the reader: the logic of this map, and what they will be able to do at the end."),
  job: text(60).optional().describe("Only when the description says the person wants to be hired for this: the job title as postings write it, in English."),
  lines: z.array(z.object({ id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40), name: text(30) })).min(1).max(6).describe("The themes, one metro line each."),
  stations: z.array(NewStation).min(3).max(24).describe("In learning order."),
});
export const NewLink = z.object({
  url: z.url({ protocol: /^https$/ }).max(500), type: z.enum(["article", "video", "course", "docs"]),
  by: text(90).describe("Who publishes it, and why they can be trusted: \"Kubernetes, official documentation\"."),
  note: text(200).describe("One sentence: what this page gives the reader."),
});
/** `unread`: a page the person added and that the app could not open. */
export type Link = { url: string; title: string; type: "article" | "video" | "course" | "docs"; by: string; note: string; date: string | null; added: string; from: "claude" | "you"; unread?: string };
export type Station = { id: string; name: string; line: string; needs: string[]; hours: number; why: string; from?: string; lesson?: z.infer<typeof StationLesson>; proves?: string[]; links: Link[]; is?: Marked; on?: string };
/** What an offer asks for: a station of a field map (`ai/rag`), or a name of its own. */
export type Ask = { id: string; name: string; need: Need["need"]; quote?: string };
/** The document a project was made from, and what it demands. The text stays on this computer and with Claude. */
export type ForDocument = { title: string; weeks?: number; asks: (Ask & { kind: "result" | "limit" | "date" })[]; text?: string };
/** The offer a project was made from. `left`: what it also asks for and that the project does not show. */
export type ForOffer = { ref: string; title: string; company: string; url?: string; weeks: number; asks: Ask[]; left: string[]; text?: string };
export type Project = {
  id: string; name: string; description: string; hoursPerWeek: number; created: string; made: string | null; summary: string; job?: string;
  lines: { id: string; name: string }[]; stations: Station[]; work: { step: string; since: string } | null; problem?: string; offer?: ForOffer; document?: ForDocument;
};
export type Owned = Project & { person: string };

/** A map drawn by somebody else is checked before it is kept: real lines, no station twice, nothing that waits for itself. */
export function toStations(atlas: Atlas, d: z.infer<typeof Drawing>, old: Station[] = []): Station[] {
  const lines = new Set(d.lines.map((l) => l.id)), ids = new Map<string, string>(), before = new Map(old.map((s) => [s.from ?? s.id, s]));
  for (const s of d.stations) { const id = slug(s.name); if (!id || [...ids.values()].includes(id)) throw new RoadmapError(`Two stations are called "${s.name}".`); ids.set(s.name.toLowerCase(), id); }
  const real = new Set(ids.values());
  const out = d.stations.map((s): Station => {
    if (!lines.has(s.line)) throw new RoadmapError(`"${s.name}" is on a line that does not exist: ${s.line}. Lines: ${[...lines].join(", ")}.`);
    if (s.from) { const [map, skill] = s.from.split("/"); atlas.get(map).skill(skill); } else if (!s.lesson) throw new RoadmapError(`"${s.name}" needs a lesson, or \`from\` when a field map has this station.`);
    const id = slug(s.name), needs = [...new Set(s.needs.map((n) => ids.get(n.toLowerCase()) ?? n))].filter((n) => n !== id), lost = needs.filter((n) => !real.has(n)), was = before.get(s.from ?? id);
    if (lost.length) throw new RoadmapError(`"${s.name}" comes after stations that are not in this project: ${lost.join(", ")}.`);
    return { id, name: s.name, line: s.line, needs, hours: s.hours, why: s.why, ...(s.from ? { from: s.from } : { lesson: s.lesson }), ...(s.proves?.length ? { proves: [...new Set(s.proves)] } : {}), links: was?.links ?? [], ...(was?.is ? { is: was.is, on: was.on } : {}) };
  });
  const byId = new Map(out.map((s) => [s.id, s])), state = new Map<string, "open" | "done">(), order: Station[] = [];
  const visit = (s: Station) => {
    if (state.get(s.id) === "done") return;
    if (state.get(s.id) === "open") throw new RoadmapError(`"${s.name}" ends up waiting for itself. Check \`needs\`.`);
    state.set(s.id, "open"); s.needs.forEach((n) => visit(byId.get(n)!)); state.set(s.id, "done"); order.push(s);
  };
  out.forEach(visit);
  return order;
}
/** What a project was made from holds it: each thing asked for is shown by a station where something is made, and all of it fits in the time there is. */
export function checkAsks(of: "offer" | "document", { asks, weeks }: { asks: Ask[]; weeks?: number }, stations: Station[], hoursPerWeek: number): void {
  const ids = new Set(asks.map((a) => a.id)), named = asks.map((a) => a.id).join(", "), time = (weeks ?? Infinity) * hoursPerWeek, sum = stations.reduce((n, s) => n + s.hours, 0);
  for (const s of stations) {
    const odd = s.proves?.find((id) => !ids.has(id));
    if (odd) throw new RoadmapError(`"${s.name}" proves "${odd}", which was not chosen from this ${of}. Chosen: ${named}.`);
    if (s.from && s.proves) throw new RoadmapError(`"${s.name}" is a station of a field map: it teaches. Put \`proves\` on a station of this project where something is made.`);
  }
  const bare = asks.filter((a) => !stations.some((s) => s.proves?.includes(a.id)));
  if (bare.length) throw new RoadmapError(`Nothing in this map ${of === "offer" ? "shows" : "answers"}: ${bare.map((a) => `${a.name} (${a.id})`).join(", ")}. Add it to \`proves\` on the station whose result shows it.`);
  if (sum > time * 1.1) throw new RoadmapError(`This map takes ${sum} hours, and there are ${time}: ${weeks} weeks at ${hoursPerWeek} hours. Make the project smaller.`);
}
/** This computer and its network are not web pages. */
export const local = (host: string) => /^(localhost|\[?::1\]?|0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.(local|localhost|internal)$|^\[?f[cde]|^[^.]+$/i.test(host);
const tidyUrl = (raw: string) => { const u = new URL(raw); u.hash = ""; for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_)/i.test(k)) u.searchParams.delete(k); return u.href.replace(/\/$/, ""); };
const GONE = "This project no longer exists.", LATE = 25 * 60_000;
/** A build that stopped with its program is not running any more. */
export const working = (p: Pick<Project, "work">) => !!p.work && Date.now() - Date.parse(p.work.since) < LATE;

export class Projects {
  readonly atlas: Atlas;
  private moved?: Promise<void>;
  constructor(atlas: Atlas) { this.atlas = atlas; }
  private get db() { return this.atlas.people.db; }
  private tell(q: Query) { return q("select pg_notify('roadmap', 'projects')"); }

  /** Projects used to live inside a person's roadmap on one map. They move here once, with their stations and their articles. */
  private async move() {
    await this.db.tx(async (q) => {
      for (const r of await q("select person, map, data from roadmaps where jsonb_array_length(coalesce(data->'projects', '[]'::jsonb)) > 0 for update")) {
        const store = this.atlas.ids().includes(r.map) ? this.atlas.get(r.map) : null, map = store?.roadmap();
        for (const x of r.data.projects as Row[]) {
          const found = (x.stops as Row[]).flatMap((s) => { const k = map?.skills.find((y) => y.id === s.skill); return k ? [{ s, k }] : []; }), here = new Set(found.map(({ k }) => k.id)), used = new Set(found.map(({ k }) => k.line));
          const p: Project = {
            id: x.id, name: x.name, description: x.description, hoursPerWeek: x.hoursPerWeek, created: x.created, made: x.made || null, work: null,
            summary: [x.summary, x.missing?.length ? `It also needs: ${x.missing.join(", ")}.` : ""].filter(Boolean).join(" "),
            lines: (map?.lines ?? []).filter((l) => used.has(l.id)).map(({ id, name }) => ({ id, name })),
            stations: found.map(({ s, k }) => ({ id: k.id, name: k.name, line: k.line, needs: k.prereqs.filter((n) => here.has(n)), hours: s.hours, why: s.why, from: `${r.map}/${k.id}`, links: [] })),
          };
          const [taken] = await q("select 1 from projects where person = $1 and id = $2", [r.person, p.id]), id = taken ? `${p.id}-${r.map}` : p.id;
          await q("insert into projects (person, id, data) values ($1, $2, $3) on conflict do nothing", [r.person, id, JSON.stringify({ ...p, id })]);
          for (const t of ["articles", "searches"]) await q(`update ${t} set map = '${PROJECTS}', goal = $3 where map = $1 and goal = $2`, [r.map, `project:${r.person}:${p.id}`, `project:${r.person}:${id}`]);
        }
        await q("insert into roadmap_history (person, map, data) values ($1, $2, $3) on conflict do nothing", [r.person, r.map, JSON.stringify(r.data)]);
        await q("update roadmaps set data = data - 'projects' where person = $1 and map = $2", [r.person, r.map]);
      }
    });
  }
  private ready() { return (this.moved ??= this.move().catch((e) => { this.moved = undefined; throw e; })); }

  async list(person?: string): Promise<Owned[]> {
    await this.ready();
    return (await this.db.query("select x.person, x.id, x.data from projects x join people p on p.id = x.person where x.deleted is null and p.deleted is null and ($1::text is null or x.person = $1) order by x.created desc, x.id", [person ?? null])).map((r) => ({ ...r.data, id: r.id, person: r.person }));
  }
  /** By id or by name. */
  async get(person: string, ref: string): Promise<Owned> {
    const all = await this.list(person), found = all.find((p) => p.id === ref) ?? all.find((p) => p.name.toLowerCase() === ref.trim().toLowerCase());
    if (!found) throw new RoadmapError(`There is no project "${ref}". Projects: ${all.map((p) => p.id).join(", ") || "none"}.`);
    return found;
  }
  async create(person: string, input: unknown, from: { offer?: ForOffer; document?: ForDocument } = {}): Promise<Owned> {
    const v = parse(NewProject, input), all = await this.list(person), name = v.name ?? firstWords(v.description);
    if (all.length >= MAX_PROJECTS) throw new RoadmapError(`${MAX_PROJECTS} projects is the limit. Delete one first.`);
    return this.db.tx(async (q) => {
      const ids = new Set((await q("select id from projects where person = $1", [person])).map((r) => r.id)), base = slug(name) || "project";
      let id = base;
      for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
      const p: Project = { id, name, description: v.description, hoursPerWeek: v.hoursPerWeek, created: today(), made: null, summary: "", lines: [], stations: [], work: null, ...from };
      await q("insert into projects (person, id, data) values ($1, $2, $3)", [person, id, JSON.stringify(p)]);
      await this.tell(q);
      return { ...p, person };
    });
  }
  /** Every change goes through here. The row is held during the change, and the first change of a day keeps the version from before it. */
  async change<T>(person: string, id: string, change: (p: Project) => T): Promise<T> {
    await this.ready();
    return this.db.tx(async (q) => {
      const [row] = await q("select data from projects where person = $1 and id = $2 and deleted is null for update", [person, id]);
      if (!row) throw new RoadmapError(GONE);
      const p: Project = structuredClone(row.data), out = change(p);
      await q("insert into roadmap_history (person, map, data) values ($1, $2, $3) on conflict do nothing", [person, `project:${id}`, JSON.stringify(row.data)]);
      await q("update projects set data = $3 where person = $1 and id = $2", [person, id, JSON.stringify(p)]);
      await this.tell(q);
      return out;
    });
  }
  async edit(person: string, id: string, input: unknown) { const v = parse(NewProject.partial().extend({ hoursPerWeek: NewProject.shape.hoursPerWeek.unwrap().optional() }), input); return this.change(person, id, (p) => { Object.assign(p, Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined))); }); }
  /** Hidden, not erased. */
  async remove(person: string, id: string, name: string) {
    const p = await this.get(person, id);
    if (p.name !== name.trim()) throw new RoadmapError(`The name does not match. This project is called "${p.name}".`);
    await this.db.tx(async (q) => { await q("update projects set deleted = now() where person = $1 and id = $2", [person, p.id]); await this.tell(q); });
  }

  // The map ----------------------------------------------------------------------------------------------------------
  /** Draws the map, or draws it again. Links and marks stay with the stations that stay. */
  async draw(person: string, id: string, input: unknown): Promise<Project> {
    const d = parse(Drawing, input);
    return this.change(person, id, (p) => {
      const stations = toStations(this.atlas, d, p.stations);
      for (const kind of ["offer", "document"] as const) if (p[kind]) checkAsks(kind, p[kind], stations, p.hoursPerWeek);
      p.stations = stations;
      const used = new Set(p.stations.map((s) => s.line));
      Object.assign(p, { lines: d.lines.filter((l) => used.has(l.id)), summary: d.summary, made: today(), job: p.offer || p.document ? undefined : d.job, name: d.name && p.name === firstWords(p.description) ? d.name : p.name });
      delete p.problem;
      if (p.work) p.work.step = "Looking for sources";
      return structuredClone(p);
    });
  }
  private at(p: Project, station: string) { const s = p.stations.find((x) => x.id === station); if (!s) throw new RoadmapError(`There is no station "${station}" in this project. Stations: ${p.stations.map((x) => x.id).join(", ")}.`); return s; }
  async setStation(person: string, id: string, station: string | null, input: unknown) {
    return this.change(person, id, (p) => {
      const old = station ? this.at(p, station) : null, base = old && { name: old.name, line: old.line, needs: old.needs, hours: old.hours, why: old.why, from: old.from, lesson: old.lesson, proves: old.proves }, next = parse(NewStation, { ...base, ...(input as object) });
      const rename = (n: string) => (n === old?.id ? slug(next.name) : n), others = p.stations.filter((s) => s !== old).map((s) => ({ ...s, needs: s.needs.map(rename) }));
      const all = toStations(this.atlas, { summary: "x", lines: p.lines, stations: [...others, next].map((s) => ({ name: s.name, line: s.line, needs: s.needs, hours: s.hours, why: s.why, from: s.from, lesson: s.lesson, proves: s.proves })) }, p.stations);
      const mine = all.find((s) => s.id === slug(next.name))!;
      if (old) Object.assign(mine, { links: old.links, ...(old.is ? { is: old.is, on: old.on } : {}) });
      p.stations = all;
      return mine;
    });
  }
  removeStation(person: string, id: string, station: string) { return this.change(person, id, (p) => { const s = this.at(p, station); if (p.stations.length <= 1) throw new RoadmapError("A project keeps at least one station."); p.stations = p.stations.filter((x) => x !== s).map((x) => ({ ...x, needs: [...new Set(x.needs.flatMap((n) => (n === s.id ? s.needs : [n])))] })); const used = new Set(p.stations.map((x) => x.line)); p.lines = p.lines.filter((l) => used.has(l.id)); }); }

  // Links ------------------------------------------------------------------------------------------------------------
  /** A link found by Claude is kept only when its page opens. One that the person adds is theirs: it is kept anyway, and says so when it could not be opened. */
  async link(person: string, id: string, station: string, input: unknown, from: Link["from"]): Promise<Link> {
    const raw = input as { url?: string; note?: string }, given = String(raw?.url ?? "").trim(), url = URL.parse(/^https?:\/\//i.test(given) ? given : `https://${given}`);
    if (!url || !/^https?:$/.test(url.protocol) || local(url.hostname) || url.username) throw new RoadmapError("This is not the address of a web page.");
    this.at(await this.get(person, id), station);
    const v = from === "claude" ? parse(NewLink, raw) : { type: YOUTUBE.test(url.hostname) ? "video" as const : "article" as const, by: "", note: String(raw.note ?? "").trim().slice(0, 200) };
    const e = await this.atlas.get().open(url.href), host = url.hostname.replace(/^www\./, "");
    if (from === "claude" && e.problem) throw new RoadmapError(`${e.problem} Choose another page.`);
    if (from === "claude" && !e.title) throw new RoadmapError("The page has no title, so nothing says what it is. Choose another page.");
    if (local(new URL(e.url).hostname)) throw new RoadmapError("This is not the address of a web page.");
    const link: Link = { ...v, url: tidyUrl(e.problem ? url.href : e.url), title: (e.problem ? "" : e.title)?.slice(0, 200) || host, by: v.by || (e.author ?? host).slice(0, 90), date: (e.problem ? null : e.updated ?? e.published) ?? null, added: today(), from, ...(e.problem ? { unread: e.problem } : {}) };
    return this.change(person, id, (p) => {
      const s = this.at(p, station);
      if (s.links.some((l) => l.url === link.url)) throw new RoadmapError("This page is already on the station.");
      if (s.links.length >= MAX_LINKS) throw new RoadmapError(`${MAX_LINKS} links is the limit for a station. Remove one first.`);
      s.links.push(link);
      return link;
    });
  }
  unlink(person: string, id: string, station: string, url: string) { return this.change(person, id, (p) => { const s = this.at(p, station), n = s.links.length; s.links = s.links.filter((l) => l.url !== url); if (s.links.length === n) throw new RoadmapError("This link is not on the station."); }); }

  // Marks ------------------------------------------------------------------------------------------------------------
  /** A station taken from a field map shares the mark the person has there. */
  async mark(person: string, id: string, station: string, status: unknown): Promise<Status> {
    const is = parse(Status, status), s = this.at(await this.get(person, id), station);
    if (is === "proven") throw new RoadmapError("A station turns gold through a reviewed project, not by hand.");
    if (s.from) { const [map, skill] = s.from.split("/"), store = this.store(map); if (store?.roadmap().skills.some((x) => x.id === skill) && (await store.profiles()).some((p) => p.id === person)) await store.setStatus(person, skill, is); }
    return this.change(person, id, (p) => { const x = this.at(p, station); if (is === "unmarked") { delete x.is; delete x.on; } else { x.is = is; x.on = today(); } return is; });
  }
  private store(map: string): Store | null { return this.atlas.ids().includes(map) ? this.atlas.get(map) : null; }
  /** The project as the page and the tools show it: marks, lessons and sources of the field maps are read now, never copied. */
  view(p: Owned, profiles: Map<string, Profile[]>) {
    // The text it was made from is long, and stays where it is.
    const bare = <T extends { text?: string }>(x: T | undefined) => { if (!x) return undefined; const { text: _, ...rest } = x; return rest; };
    return { ...p, offer: bare(p.offer), document: bare(p.document), work: working(p) ? p.work : null, problem: p.work && !working(p) ? "Claude stopped before the end. Try again." : p.problem, stations: p.stations.map((s) => {
      const [map, id] = s.from?.split("/") ?? [], store = map ? this.store(map) : null, k = store?.roadmap().skills.find((x) => x.id === id), there = k ? statusIn(profiles.get(map)?.find((x) => x.id === p.person), id) : "unmarked", own = s.is ?? "unmarked", experts = new Map(store?.experts().map((e) => [e.id, e.name]));
      return { ...s, status: higher(there, own) ? there : own, ...(k ? { name: k.name, field: store!.info().name, lesson: k.lesson } : {}),
        sources: (k?.resources ?? []).filter((r) => r.checked.ok).slice(0, 6).map((r) => ({ url: r.url, title: r.title, type: r.type, by: experts.get(r.expert) ?? r.author ?? "", note: r.note, date: r.updated ?? r.published ?? null })) };
    }) };
  }
  async views(person?: string) {
    const all = await this.list(person), maps = [...new Set(all.flatMap((p) => p.stations.flatMap((s) => (s.from ? [s.from.split("/")[0]] : []))))].filter((m) => this.store(m));
    const profiles = new Map(await Promise.all(maps.map(async (m) => [m, await this.atlas.get(m).profiles()] as const)));
    return all.map((p) => this.view(p, profiles));
  }
  async see(person: string, ref: string) { const { id } = await this.get(person, ref); return (await this.views(person)).find((p) => p.id === id)!; }
}
/** A name until Claude finds a better one. */
export const firstWords = (s: string) => { const t = s.replace(/\s+/g, " ").trim(), cut = t.length <= 44 ? t : t.slice(0, 44).replace(/\s+\S*$/, ""); return cut.replace(/[.,;:!?]+$/, "").slice(0, 60) || "Project"; };
