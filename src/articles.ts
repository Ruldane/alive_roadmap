// The daily reading: a few recent articles for each map, found by Claude Code, checked here before anyone sees them.
import { z } from "zod";
import type { Db } from "./db.ts";
import { today } from "./rules.ts";
import { PROJECTS, type Projects } from "./projects.ts";
import { parse, RoadmapError, type Store } from "./store.ts";
import { expertFor, type Evidence } from "./verify.ts";

export const MAX_ARTICLE_DAYS = 30, MAX_PROJECT_DAYS = 180, PER_DAY = 4;
export const NewArticle = z.object({
  url: z.url({ protocol: /^https$/ }).max(500),
  about: z.string().trim().min(40).max(400).describe("What the article teaches, in two plain sentences. Your own words."),
  why: z.string().trim().min(30).max(300).describe("What reading it gives this person that most candidates do not have. Concrete, no hype."),
  skills: z.array(z.string().max(60)).min(1).max(4).describe("Ids of the stations it belongs to."),
  by: z.string().trim().min(3).max(120).optional().describe("Only for a project: who writes it, and why they can be trusted on this subject."),
});
export type Article = { id: number; url: string; title: string; by: string; published: string; minutes: number | null; about: string; why: string; skills: string[]; found: string; goal: string; read: string | null };
export type Search = { goal: string; day: string; running: boolean; found: number | null; problem: string | null };

/** The same page behind two addresses is one article. */
export function tidy(raw: string) {
  const u = new URL(raw);
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|ref$|ref_|source$|fbclid|gclid|mc_)/i.test(k)) u.searchParams.delete(k);
  return u.href.replace(/\/$/, "");
}
/** "Lies and benchmarks – Hamel's Blog": the end of the title repeats who wrote it. */
export function shortTitle(title: string, names: string[]) {
  const m = title.match(/^(.{12,}?)\s+[-–—|·]\s+([^-–—|·]{2,40})$/), flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return m && names.some((n) => n.split(/\s+/).some((w) => flat(w).length > 2 && flat(m[2]).includes(flat(w)))) ? m[1].trim() : title;
}
/** An article to read: it has a title, a date that is recent enough, and it is in English. */
function readable(e: Evidence, limit: number) {
  if (e.handle) throw new RoadmapError("This is a video. The daily list holds articles to read.");
  if (!e.title) throw new RoadmapError("The page has no title.");
  if (!e.published) throw new RoadmapError("No publication date can be read on the page, so its age cannot be checked.");
  if ((Date.parse(today()) - Date.parse(e.published)) / 86_400_000 > limit) throw new RoadmapError(`Too old: published ${e.published}, and the limit is ${limit} days.`);
  if (e.english === false) throw new RoadmapError("The article is not in English.");
}
const FIELDS = `a.id, a.url, a.title, a.by_name as "by", a.published, a.minutes, a.about, a.why, a.skills, a.found, a.goal`;

export class Articles {
  private db: Db;
  constructor(db: Db) { this.db = db; }

  /** `goals`: empty means every goal except the private ones, which belong to one person. */
  async list(map: string, { person, goals = [], limit = 90 }: { person?: string; goals?: string[]; limit?: number } = {}): Promise<Article[]> {
    return (await this.db.query(`select ${FIELDS}, r.on_day as read from articles a left join reads r on r.article = a.id and r.person = $2 where a.map = $1 and (case when $4::text[] = '{}' then a.goal not like '%:%:%' else a.goal = any($4) end) order by a.found desc, a.id desc limit $3`, [map, person ?? null, limit, goals])) as Article[];
  }
  async mark(person: string, id: number, read: boolean) {
    if (!Number.isInteger(id) || !(await this.db.query("select 1 from articles where id = $1", [id])).length) throw new RoadmapError("This article is no longer on the list.");
    // The same page can be on the lists of two goals: reading it once is enough.
    const same = "select b.id from articles a join articles b on b.url = a.url where a.id = $2";
    if (read) await this.db.query(`insert into reads (person, article) select $1, id from (${same}) x on conflict do nothing`, [person, id]);
    else await this.db.query(`delete from reads where person = $1 and article in (${same})`, [person, id]);
    await this.db.query("select pg_notify('roadmap', 'articles')");
  }

  /** Adds one article after opening its page. The title, the author and the date come from the page, never from the caller. */
  async add(store: Store, goal: string, input: unknown): Promise<Article> {
    const v = parse(NewArticle, input), map = store.info().id;
    for (const id of v.skills) store.skill(id);
    const e = await store.open(v.url), expert = e.problem ? undefined : expertFor(e, store.experts());
    if (e.problem) throw new RoadmapError(e.problem);
    if (!expert) throw new RoadmapError(`${new URL(e.url).hostname} does not belong to anyone on the list of recognised experts. See list_experts.`);
    readable(e, MAX_ARTICLE_DAYS);
    const url = tidy(e.url);
    if (store.roadmap().skills.some((s) => s.resources.some((r) => tidy(r.url) === url))) throw new RoadmapError("This page is already a resource of a station.");
    return this.keep(map, goal, v, e, e.author && e.author !== expert.name ? `${e.author.slice(0, 80)}, ${expert.name}` : expert.name, [expert.name]);
  }
  /** For a project, any subject and any serious author. The page must open, show its date and be in English. */
  async addToProject(projects: Projects, person: string, id: string, input: unknown): Promise<Article> {
    const v = parse(NewArticle, input), p = await projects.get(person, id), lost = v.skills.filter((s) => !p.stations.some((x) => x.id === s));
    if (lost.length) throw new RoadmapError(`There is no station "${lost[0]}" in this project. Stations: ${p.stations.map((s) => s.id).join(", ")}.`);
    if (!v.by) throw new RoadmapError("Say in `by` who writes it, and why they can be trusted.");
    const e = await projects.atlas.get().open(v.url);
    if (e.problem) throw new RoadmapError(e.problem);
    readable(e, MAX_PROJECT_DAYS);
    if (p.stations.some((s) => s.links.some((l) => l.url === tidy(e.url)))) throw new RoadmapError("This page is already a source of a station.");
    return this.keep(PROJECTS, `project:${person}:${id}`, v, e, v.by, [v.by]);
  }
  private async keep(map: string, goal: string, v: z.infer<typeof NewArticle>, e: Evidence, by: string, names: string[]): Promise<Article> {
    const row = await this.db.tx(async (q) => {
      await q("select pg_advisory_xact_lock(hashtext($1))", [`articles ${map} ${goal}`]);
      if ((await q("select count(*)::int as n from articles where map = $1 and goal = $2 and found = current_date", [map, goal]))[0].n >= PER_DAY) throw new RoadmapError(`Today's list is full: ${PER_DAY} articles a day is the limit.`);
      const [made] = await q(`insert into articles as a (map, url, title, by_name, published, minutes, about, why, skills, goal) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing returning ${FIELDS}`,
        [map, tidy(e.url), shortTitle(e.title!, [...names, new URL(e.url).hostname.split(".").at(-2)!]).slice(0, 200), by, e.published, (e.words ?? 0) >= 250 ? Math.max(1, Math.min(90, Math.round(e.words! / 230))) : null, v.about, v.why, v.skills, goal]);
      if (!made) throw new RoadmapError("This article was suggested before.");
      await q("select pg_notify('roadmap', 'articles')");
      return made;
    });
    return { ...row, read: null } as Article;
  }

  // The daily search -------------------------------------------------------------------------------------------------
  async searches(map: string): Promise<Search[]> {
    return (await this.db.query("select distinct on (goal) goal, day, ended is null and started > now() - interval '20 minutes' as running, found, problem from searches where map = $1 order by goal, day desc", [map])) as Search[];
  }
  /** True for one program only: the one that may search now. A search that stopped halfway can be taken again after 20 minutes. */
  async claim(map: string, goal: string, again = false): Promise<boolean> {
    const rows = await this.db.query(`insert into searches as s (map, goal) values ($1, $2) on conflict (map, goal, day) do update set started = now(), ended = null, problem = null
      where (s.ended is null and s.started < now() - interval '20 minutes') or (s.ended is not null and ($3 or (s.problem is not null and s.ended < now() - interval '1 hour'))) returning map`, [map, goal, again]);
    await this.db.query("select pg_notify('roadmap', 'articles')");
    return rows.length > 0;
  }
  /** `found` is given for a search that does not look for articles. */
  async finish(map: string, goal: string, problem: string | null, found?: number): Promise<number> {
    const [r] = await this.db.query(`update searches s set ended = now(), problem = $3, found = coalesce($4::int, (select count(*)::int from articles a where a.map = s.map and a.goal = s.goal and a.found = s.day))
      where s.map = $1 and s.goal = $2 and s.day = (select max(day) from searches where map = $1 and goal = $2) returning found`, [map, goal, problem, found ?? null]);
    await this.db.query("select pg_notify('roadmap', 'articles')");
    return r?.found ?? 0;
  }
}
