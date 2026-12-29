// From an offer to a project: what the offer asks for, what the person cannot show yet, and one small thing to build that shows it.
import { z } from "zod";
import { skillsIn } from "./demand.ts";
import { matches, prepare } from "./match.ts";
import type { Openings } from "./openings.ts";
import { has, type Need } from "./profiles.ts";
import { NewProject, PROJECTS, type Ask, type Owned, type Projects } from "./projects.ts";
import { parse, RoadmapError, slug, type Atlas, type Store } from "./store.ts";

export const MAX_ASKS = 5;
/** `fresh:12` is an offer the app found. `kept:ai:acme-engineer` is one the person brought to a map. */
export const OfferRef = z.string().regex(/^(fresh:\d+|kept:[a-z0-9-]+:[a-z0-9-]+)$/, "This is not an offer of the app.");
export const FromOffer = z.object({
  offer: OfferRef.describe("\"fresh:12\" for an offer of list_openings, \"kept:<map>:<id>\" for one of get_profile."),
  asks: z.array(z.string()).min(1, "Choose at least one skill to show.").max(MAX_ASKS, `${MAX_ASKS} skills is the limit: a small project shows a few things well.`).describe("Ids, from read_offer_gaps: what the project must show."),
  weeks: z.number().int().min(1).max(12).default(3).describe("When it must be finished."),
  hoursPerWeek: NewProject.shape.hoursPerWeek,
  idea: z.string().trim().max(1000).default("").describe("What the person would like to build, in their words. Empty lets Claude choose."),
});
export type Choice = Ask & { known: boolean };
export type OfferRead = { ref: string; title: string; company: string; url?: string; map: string; asks: Choice[]; text?: string };

/** Headings that stick to the first sentence below them, once the page is plain text. */
const HEADING = /^(about (the )?(role|job|team|position)|what (you['’]ll|you will|we['’]re|we are) (do|bring|need|looking for)|(key )?(responsibilities|requirements|qualifications)|your (role|profile|mission)|nice to have)\b[:\s]*/i;
const ASKS = /\b(experience|ability|knowledge|familiar\w*|proficien\w*|skills?|expertise|expérience|maîtrise|connaissances?)\b|^(build|develop|design|create|maintain|write|review|own|run|lead|deploy|work|you)\b/i, TALKS = /\b(is|are|we['’]re) (hiring|seeking|looking for)\b|\b(seeking|recherch\w+)\b/i;
/** The words of the posting around a skill, never a sentence of ours. A line that asks for something comes before one that presents the company. */
export function quoteFor(text: string, terms: string[]): string | undefined {
  const worth = (s: string) => (ASKS.test(s) ? 2 : 0) - (TALKS.test(s) ? 3 : 0);
  const s = text.split(/(?<=[.!?;:])\s+|\n+/).map((x) => x.trim().replace(HEADING, "")).filter((x) => matches(prepare(x), terms)).sort((x, y) => worth(y) - worth(x))[0];
  if (!s) return undefined;
  const words = s.split(/\s+/);
  if (words.length <= 25) return s;
  for (let at = 0; at < words.length; at += 8) { const part = words.slice(at, at + 24).join(" "); if (matches(prepare(part), terms)) return `${at ? "… " : ""}${part}${at + 24 < words.length ? " …" : ""}`; }
  return undefined;
}
/** In how many sentences the offer speaks of it: what comes back matters more than a word in a list. */
const weight = (text: string, terms: string[]) => text.split(/(?<=[.!?;:])\s+|\n+/).filter((x) => matches(prepare(x), terms)).length;
const ORDER: Record<Need["need"], number> = { must: 0, asked: 1, plus: 2 };
/** What an offer asks for, with what the person knows. The first ones are those they miss and that matter most. */
export async function readOffer(atlas: Atlas, openings: Openings, person: string, given: string): Promise<OfferRead> {
  const ref = parse(OfferRef, given), [kind, a, b] = ref.split(":"), me = async (s: Store) => (await s.profiles()).find((p) => p.id === person);
  const sorted = (list: Choice[]) => list.sort((x, y) => Number(x.known) - Number(y.known) || ORDER[x.need] - ORDER[y.need]);
  if (kind === "fresh") {
    const o = await openings.get(person, Number(a)), stores = o.map === PROJECTS ? atlas.all() : [atlas.get(o.map)];
    const read = await Promise.all(stores.map(async (s) => { const p = await me(s), { skills } = s.roadmap(), found = new Set(skillsIn(o.body, skills, o.company)); return { map: s.info().id, asks: skills.filter((k) => found.has(k.id)).sort((x, y) => weight(o.body, y.terms) - weight(o.body, x.terms)).map((k): Choice => { const quote = quoteFor(o.body, k.terms); return { id: `${s.info().id}/${k.id}`, name: k.name, need: "asked", known: has(p, k.id), ...(quote ? { quote } : {}) }; }) }; }));
    const best = read.sort((x, y) => y.asks.length - x.asks.length)[0];
    return { ref, title: o.title, company: o.company, url: o.url, map: best.map, asks: sorted(best.asks), text: o.body.slice(0, 6000) };
  }
  const store = atlas.get(a), p = await me(store), o = p?.offers.find((x) => x.id === b), byId = new Map(store.roadmap().skills.map((k) => [k.id, k]));
  if (!o) throw new RoadmapError("This offer is no longer in the profile.");
  const on = o.skills.flatMap((s): Choice[] => { const k = byId.get(s.id); return k ? [{ id: `${a}/${k.id}`, name: k.name, need: s.need, known: has(p, k.id), ...(s.quote ? { quote: s.quote } : {}) }] : []; });
  const off = o.notOnMap.filter((n) => slug(n)).map((name): Choice => ({ id: slug(name), name: name.slice(0, 60), need: "asked", known: false }));
  return { ref, title: o.title, company: o.company, ...(o.url ? { url: o.url } : {}), map: a, asks: sorted([...on, ...off.filter((x, n) => off.findIndex((y) => y.id === x.id) === n)]) };
}
/** Starts the project. Nothing is drawn yet: the map comes from Claude, and `draw` checks that it shows what was chosen. */
export async function projectFromOffer(projects: Projects, openings: Openings, person: string, input: unknown): Promise<Owned> {
  const v = parse(FromOffer, input), o = await readOffer(projects.atlas, openings, person, v.offer), chosen = new Set(v.asks), asks = o.asks.filter((x) => chosen.has(x.id)), at = o.company ? `${o.title} at ${o.company}` : o.title;
  const lost = v.asks.filter((id) => !o.asks.some((x) => x.id === id));
  if (lost.length) throw new RoadmapError(`This offer does not ask for: ${lost.join(", ")}. It asks for: ${o.asks.map((x) => x.id).join(", ") || "nothing the maps know"}.`);
  const twin = (await projects.list(person)).find((p) => p.offer?.ref === v.offer);
  if (twin) throw new RoadmapError(`This offer already has a project: "${twin.name}".`);
  return projects.create(person, { description: `${at}: a small project that shows ${asks.map((x) => x.name).join(", ")}, in ${v.weeks} ${v.weeks === 1 ? "week" : "weeks"}.${v.idea ? `\n\n${v.idea}` : ""}`, hoursPerWeek: v.hoursPerWeek }, { offer: {
    ref: v.offer, title: o.title, company: o.company, ...(o.url ? { url: o.url } : {}), weeks: v.weeks,
    asks: asks.map(({ known: _, ...x }) => x), left: o.asks.filter((x) => !chosen.has(x.id) && !x.known).map((x) => x.name), ...(o.text ? { text: o.text } : {}),
  } });
}
