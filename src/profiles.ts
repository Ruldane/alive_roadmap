// A person's roadmap on one map: the jobs to reach, what is known, offers and proofs. The general map never reads it.
// `id` and `name` are the person's: Robin has the same ones on every map.
import { z } from "zod";
import type { Skill, Status } from "./schema.ts";

export type Stop = { skill: string; hours: number; why: string };
export type Route = { role: string; from: "job" | "offers"; hoursPerWeek: number; made: string; by: "claude" | "demand"; summary: string; stops: Stop[] };
/** A job somebody goes to, with its own route. With a `name` it is their own; without one it is a job of the map.
 *  `titles`: phrases found in the titles of its postings, when the words of the name are not enough. */
export type Aim = { id: string; name?: string; titles?: string[]; added: string; route: Route | null };
export type Marked = Exclude<Status, "unmarked">;
export type Mark = { is: Marked; on: string; from: "you" | "tremplin" | "proof" };
/** "asked": the posting names it, and nothing says whether it is a must or a plus. */
export type Need = { id: string; need: "must" | "asked" | "plus"; quote?: string };
export type Offer = {
  id: string; title: string; company: string; url?: string; from: "pasted" | "resume-studio"; ref?: string; open: boolean; stage?: string; added: string;
  by: "claude" | "terms"; verdict?: string; skills: Need[]; notOnMap: string[];
};
export type Criterion = { id: string; text: string };
export type Brief = { title: string; goal: string; build: string; criteria: Criterion[]; hours: number; by: "claude" | "lesson" };
export type Result = { id: string; met: boolean; note: string; file?: string; quote?: string; link?: string };
/** `left`: readable files that were too many to open. */
export type Review = { repo: string; commit: string; on: string; passed: boolean; summary: string; results: Result[]; by: string; left: number };
export type Proof = { brief: Brief; made: string; review?: Review; sent?: string };
/** A Tremplin skill that may be one of the map's stations. It waits for a yes or a no. */
export type Waiting = { name: string; skill: string; level: Marked; sure: boolean };
/** `missing`: what it needs and no station covers. */
export type Project = { id: string; name: string; description: string; hoursPerWeek: number; created: string; made: string; by: "claude" | "words"; summary: string; stops: Stop[]; missing: string[] };
export type Profile = {
  id: string; name: string; jobs: Aim[]; hoursPerWeek: number; about: string; created: string;
  status: Record<string, Mark>; offersRoute: Route | null; projects: Project[]; offers: Offer[]; proofs: Record<string, Proof>;
  /** What was answered for each Tremplin skill, and the level last applied. `skill: null` means "not this one". */
  matches: Record<string, { skill: string | null; level: Marked; sure: boolean }>; waiting: Waiting[];
  /** `relay`: Tremplin had news, and Resume Studio has not read it yet. */
  synced: { tremplin?: string; resume?: string; relay?: boolean };
  /** The day each station learned here was told to the other app. */
  sent?: { tremplin?: Record<string, string>; resume?: Record<string, string> };
  /** Stations Tremplin never confirmed, and that the person does not want to send again. */
  left?: string[];
  /** Applications the person removed from this map: they do not come back. */
  dropped?: string[];
};

export const MAX_JOBS = 20;
const job = z.string().trim().min(2, "Give the job a name.").max(60);
/** The store checks that the job fits the map. */
export const NewJob = z.object({
  job: job.describe("Id or name of a job of the map, or the name of another job as postings write it: \"Full-Stack Developer\"."),
  titles: z.array(z.string().trim().min(2).max(60)).max(12).optional().describe("Only for a job that is not on the map, and only when the words of its name are not enough: phrases found in the titles of its postings. 'secur*' matches any ending."),
});
export const NewProfile = z.object({
  name: z.string().trim().min(1, "Give the profile a name.").max(40),
  jobs: z.array(job).max(MAX_JOBS).default([]).describe("The jobs this person is going to: ids or names. Empty when it is not decided."),
  hoursPerWeek: z.number().int().min(1, "Give between 1 and 80 hours a week.").max(80, "Give between 1 and 80 hours a week.").default(8),
  about: z.string().trim().max(1500).default(""),
});
export type NewRoadmap = Omit<z.infer<typeof NewProfile>, "name">;
export const RoadmapChanges = z.object({ hoursPerWeek: NewProfile.shape.hoursPerWeek.unwrap(), about: NewProfile.shape.about.unwrap() }).partial();
export const blank = (id: string, { jobs: _, ...v }: z.infer<typeof NewProfile>, created: string): Profile => ({ id, ...v, jobs: [], created, status: {}, offersRoute: null, projects: [], offers: [], proofs: {}, matches: {}, waiting: [], synced: {} });

type Old = Omit<Profile, "jobs" | "offersRoute"> & { job?: string; route?: Route | null };
/** Rows written when a roadmap had a single job. */
export function upgraded(row: Profile | Old): Profile {
  if ("jobs" in row) return row;
  const { job, route = null, ...p } = row, to = route?.from === "job" ? route : null, ids = [...new Set([job, to?.role])].filter((x) => !!x) as string[];
  return { ...p, jobs: ids.map((id) => ({ id, added: p.created, route: to?.role === id ? to : null })), offersRoute: route?.from === "offers" ? route : null };
}

const RANK: Record<Status, number> = { unmarked: 0, learning: 1, known: 2, proven: 3 };
export const higher = (a: Status, b: Status) => RANK[a] > RANK[b];
export const statusIn = (p: Profile | undefined, skill: string): Status => p?.status[skill]?.is ?? "unmarked";
export const has = (p: Profile | undefined, skill: string) => RANK[statusIn(p, skill)] >= RANK.known;

/** `completes`: for how many offers it is the last station missing, nice-to-haves aside. */
export type Best = { skill: string; asked: number; completes: number; score: number };
/** The missing skills that bring this person closest to the most open offers. An offer with one gap left weighs more than one with ten. */
export function nextBest(p: Profile, skills: Skill[]): Best[] {
  const real = new Set(skills.map((s) => s.id)), out = new Map<string, Best>();
  for (const o of p.offers.filter((x) => x.open)) {
    const gaps = o.skills.filter((s) => real.has(s.id) && !has(p, s.id)), main = gaps.filter((s) => s.need !== "plus");
    for (const g of gaps) {
      const b = out.get(g.id) ?? { skill: g.id, asked: 0, completes: 0, score: 0 };
      b.asked++;
      if (g.need !== "plus") { b.score += 1 + 1 / main.length; if (main.length === 1) b.completes++; } else b.score += 0.4;
      out.set(g.id, b);
    }
  }
  return [...out.values()].sort((a, b) => b.score - a.score || b.asked - a.asked || a.skill.localeCompare(b.skill));
}
