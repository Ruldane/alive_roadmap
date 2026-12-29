import { expertFor, type Evidence } from "./verify.ts";
import type { Expert } from "./schema.ts";

export const MAX_AGE_MONTHS = 24, MIN_VIDEO_VIEWS = 10_000, MIN_UDEMY_REVIEWS = 10_000;

export const today = () => new Date().toISOString().slice(0, 10);
export function monthsAgo(n: number, from = today()) { const d = new Date(from); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 10); }

/** Why this page cannot be used, or undefined when it can. */
export function refusal(e: Evidence, experts: Expert[]): string | undefined {
  if (e.problem) return e.problem;
  const expert = expertFor(e, experts);
  if (!expert) return e.handle ? `The channel @${e.handle} is not on the list of recognised experts.` : `${new URL(e.url).hostname} does not belong to anyone on the list of recognised experts.`;
  if (!e.title) return "The page has no title.";
  const date = e.updated ?? e.published;
  if (!date) return "No date can be read on the page, so its age cannot be checked.";
  if (date < monthsAgo(MAX_AGE_MONTHS)) return `Too old: last dated ${date}, and the limit is ${MAX_AGE_MONTHS} months.`;
  if (e.handle && (e.views ?? 0) < MIN_VIDEO_VIEWS) return `Only ${e.views ?? 0} views. Videos need at least ${MIN_VIDEO_VIEWS}.`;
}
