// How the market moves. One small file per count, never rewritten: a lost week cannot be counted again later.
import { createHash } from "node:crypto";
import type { Sample } from "./demand.ts";
import type { RoleId } from "./jobs.ts";

type Counted = { id: string; terms: string[] };
/** `skills` maps each id to a fingerprint of its search words. In `list`, a is the age of the posting in days, c and s are positions in `companies` and in the keys of `skills`. */
export type Snapshot = { on: string; companies: string[]; skills: Record<string, string>; list: { a: number; c: number; r: RoleId[]; s: number[] }[] };
export type Move = { from: number; to: number; since: string; moved: "up" | "down" | null };
export type Trend = { overall: Move | null; byRole: Partial<Record<RoleId, Move>>; history: [on: string, share: number][] };

/** A week, give or take a day, so that two counts of the same weekend are never called a movement. */
export const MIN_DAYS = 6, WANTED_DAYS = 28;
/** Both sides look back over the same length of time, whatever period the count itself covered. */
export const WINDOW_DAYS = 180;
/** 85 skills are compared at once, so the bar is high: chance alone should almost never draw an arrow. */
export const MIN_POSTINGS = 30, MIN_CHANGE = 0.02, MIN_Z = 3;
const HISTORY = 26;

const fingerprint = (terms: string[]) => createHash("sha256").update([...terms].sort().join("\n")).digest("hex").slice(0, 12);
export const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function snapshot(on: string, list: Sample[], skills: Counted[]): Snapshot {
  const companies = [...new Set(list.map((p) => p.company))].sort(), at = new Map(companies.map((c, i) => [c, i])), index = new Map(skills.map((s, i) => [s.id, i]));
  return { on, companies, skills: Object.fromEntries(skills.map((s) => [s.id, fingerprint(s.terms)])), list: list.map((p) => ({ a: Math.max(0, days(p.posted, on)), c: at.get(p.company)!, r: p.roles, s: p.skills.flatMap((s) => index.get(s) ?? []) })) };
}

/** The older count to compare with: the closest to four weeks back. */
export function baseline(dates: string[], now: string): string | undefined {
  return dates.filter((d) => days(d, now) >= MIN_DAYS).sort((a, b) => Math.abs(days(a, now) - WANTED_DAYS) - Math.abs(days(b, now) - WANTED_DAYS))[0];
}

type Tally = { n: number; hits: number[]; by: Map<string, { n: number; hits: Map<number, number> }> };
function tally(s: Snapshot, companies: Set<string> | null) {
  const size = Object.keys(s.skills).length, fresh = (): Tally => ({ n: 0, hits: Array(size).fill(0), by: new Map() }), overall = fresh(), roles = new Map<RoleId, Tally>();
  for (const p of s.list) {
    const company = s.companies[p.c];
    if (p.a > WINDOW_DAYS || (companies && !companies.has(company))) continue;
    for (const t of [overall, ...p.r.map((r) => roles.get(r) ?? (roles.set(r, fresh()), roles.get(r)!))]) {
      const own = t.by.get(company) ?? (t.by.set(company, { n: 0, hits: new Map() }), t.by.get(company)!);
      t.n++; own.n++;
      for (const i of p.s) { t.hits[i]++; own.hits.set(i, (own.hits.get(i) ?? 0) + 1); }
    }
  }
  return { overall, roles };
}
/** Null when there is too little to compare. A change is only called a movement when chance does not explain it and no single company makes it: companies reuse one text for all their postings. */
function move(a: Tally | undefined, i: number, b: Tally | undefined, j: number, since: string): Move | null {
  if (!a || !b || a.n < MIN_POSTINGS || b.n < MIN_POSTINGS) return null;
  const from = a.hits[i] / a.n, to = b.hits[j] / b.n, both = (a.hits[i] + b.hits[j]) / (a.n + b.n), error = Math.sqrt(both * (1 - both) * (1 / a.n + 1 / b.n)), change = to - from;
  let real = Math.abs(change) >= MIN_CHANGE && Math.abs(change) >= MIN_Z * error;
  if (real) for (const company of new Set([...a.by.keys(), ...b.by.keys()])) {
    const x = a.by.get(company), y = b.by.get(company), n = a.n - (x?.n ?? 0), m = b.n - (y?.n ?? 0);
    const without = n && m ? (b.hits[j] - (y?.hits.get(j) ?? 0)) / m - (a.hits[i] - (x?.hits.get(i) ?? 0)) / n : 0;
    if (without * Math.sign(change) < MIN_CHANGE) { real = false; break; }
  }
  return { from, to, since, moved: real ? (change > 0 ? "up" : "down") : null };
}

/** `counts` go from oldest to newest. Companies missing on one side are left out of both, so a job board that did not answer moves nothing. */
export function trends(counts: Snapshot[], skills: Counted[]): Map<string, Trend> {
  const now = counts.at(-1), out = new Map<string, Trend>();
  if (!now) return out;
  const since = baseline(counts.map((c) => c.on), now.on), old = counts.find((c) => c.on === since);
  const shared = old && new Set(old.companies.filter((c) => now.companies.includes(c))), before = old && tally(old, shared!), after = old && tally(now, shared!);
  const recent = counts.slice(-HISTORY).map((c) => ({ c, ids: Object.keys(c.skills), all: tally(c, null).overall }));
  const oldIds = old ? Object.keys(old.skills) : [], nowIds = Object.keys(now.skills);
  for (const s of skills) {
    const print = fingerprint(s.terms), i = oldIds.indexOf(s.id), j = nowIds.indexOf(s.id);
    // Other search words count other things: such a pair says nothing about the market.
    const fair = old && i >= 0 && j >= 0 && old.skills[s.id] === print && now.skills[s.id] === print;
    const byRole: Trend["byRole"] = {};
    if (fair) for (const [role, t] of after!.roles) { const m = move(before!.roles.get(role), i, t, j, old.on); if (m) byRole[role] = m; }
    out.set(s.id, {
      overall: fair ? move(before!.overall, i, after!.overall, j, old.on) : null, byRole,
      history: recent.flatMap(({ c, ids, all }) => (c.skills[s.id] === print && all.n ? [[c.on, all.hits[ids.indexOf(s.id)] / all.n] as [string, number]] : [])),
    });
  }
  return out;
}
