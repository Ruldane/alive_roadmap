import type { Posting, RoleId } from "./jobs.ts";
import { matches, prepare } from "./match.ts";

/** One company with 100 openings must not decide what "the market" wants. */
export const MAX_PER_COMPANY_AND_ROLE = 12;

export type Sample = { id: string; company: string; title: string; url: string; posted: string; roles: RoleId[]; skills: string[] };
export type Demand = { overall: number; companies: number; byRole: Partial<Record<RoleId, number>> };
type Terms = { id: string; terms: string[] };

/** Keep the postings since a date, newest first, with at most MAX_PER_COMPANY_AND_ROLE per company and job. */
export function sample(postings: Posting[], since: string): Posting[] {
  const used = new Map<string, number>(), out: Posting[] = [];
  for (const p of [...postings].sort((a, b) => b.posted.localeCompare(a.posted) || a.id.localeCompare(b.id))) {
    if (p.posted < since) continue;
    const roles = p.roles.filter((r) => (used.get(`${p.company}|${r}`) ?? 0) < MAX_PER_COMPANY_AND_ROLE);
    if (!roles.length) continue;
    for (const r of roles) used.set(`${p.company}|${r}`, (used.get(`${p.company}|${r}`) ?? 0) + 1);
    out.push({ ...p, roles });
  }
  return out;
}

/** Which skills a text asks for. The company's own name is removed: Snowflake saying "Snowflake" is not a request for a skill. */
export function skillsIn(text: string, skills: Terms[], company = ""): string[] {
  const own = company.length > 2 ? text.replaceAll(new RegExp(`(?<![A-Za-z0-9])${company.replace(/[^\w ]/g, "\\$&")}(?![A-Za-z0-9])`, "gi"), " ") : text;
  const ready = prepare(own);
  return skills.filter((s) => matches(ready, s.terms)).map((s) => s.id);
}

export const read = (postings: Posting[], skills: Terms[]): Sample[] =>
  postings.map(({ text, ...p }) => ({ ...p, skills: skillsIn(text, skills, p.company) }));

export function demandOf(id: string, postings: Sample[]): Demand {
  const share = (list: Sample[]) => (list.length ? Math.round((1000 * list.filter((p) => p.skills.includes(id)).length) / list.length) / 1000 : 0);
  const roles = [...new Set(postings.flatMap((p) => p.roles))];
  return {
    overall: share(postings),
    companies: new Set(postings.filter((p) => p.skills.includes(id)).map((p) => p.company)).size,
    byRole: Object.fromEntries(roles.map((r) => [r, share(postings.filter((p) => p.roles.includes(r)))])),
  };
}
