// A job that a person adds by its name. It fits a map only when real postings of that map carry the title: a cook finds none on the AI map.
import { matches, prepare } from "./match.ts";

/** Fewer than this says nothing about what the job asks for, and usually means another field. */
export const MIN_JOB_POSTINGS = 8, MIN_JOB_COMPANIES = 4;
export const plainName = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9+#]+/g, " ").trim();
/** One spelling for what companies write in several ways. */
const SPELL: [RegExp, string][] = [[/\bfull ?stack\b/g, "fullstack"], [/\bfront ?end\b/g, "frontend"], [/\bback ?end\b/g, "backend"], [/\bdev ?ops\b/g, "devops"], [/\bmachine learning\b/g, "ml"], [/\bartificial intelligence\b/g, "ai"]];
const SAME: Record<string, string> = { developer: "engineer", developers: "engineer", engineers: "engineer", programmer: "engineer", ingenieur: "engineer", developpeur: "engineer" };
/** They say how senior somebody is, not what the job is. */
const EMPTY = new Set("junior jr senior sr staff principal lead head chief entry mid level intern the a an and of for to in at with".split(" "));

export const titleWords = (s: string) => [...new Set(SPELL.reduce((t, [from, to]) => t.replace(from, to), plainName(s)).split(" ").map((w) => SAME[w] ?? w).filter((w) => w && !EMPTY.has(w)))];
/** Says if a posting's title is this job: by the given phrases, otherwise by every word of the name, in any order ("Software Engineer, Full Stack"). */
export function titled(name: string, titles: string[] = []): (title: string) => boolean {
  if (titles.length) return (t) => matches(prepare(t.replace(/[–—]/g, "-")), titles);
  const all = titleWords(name);
  return (t) => { const have = new Set(titleWords(t)); return all.length > 0 && all.every((w) => have.has(w)); };
}
