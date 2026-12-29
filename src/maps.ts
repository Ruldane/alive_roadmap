// One map per field of work. AI lives in data/, every other field in data/maps/<id>/, with the same files inside.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { sortAI, type Sort } from "./jobs.ts";
import { matches, prepare } from "./match.ts";
import { Line, ROLES } from "./schema.ts";

const phrases = z.array(z.string().trim().min(1).max(60));
export const Job = z.object({
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60), name: z.string().min(1).max(60), also: z.string().max(140).default(""),
  titles: phrases.default([]).describe("Phrases found in the titles of this job's postings. Same rules as the search words of a skill: 'secur*' matches any ending."),
});
export const MapInfo = z.object({
  id: Job.shape.id, name: z.string().min(1).max(30).describe("Short name of the field: \"Cybersecurity\"."),
  about: z.string().max(160), jobs: z.array(Job).min(1).max(14),
  not: phrases.default([]).describe("Titles with one of these phrases never belong to this map."),
});
/** A new field. Its skills are added one by one afterwards. */
export const NewMap = MapInfo.extend({
  jobs: z.array(Job.extend({ titles: phrases.min(1) })).min(1).max(14).describe("The jobs of this field. `titles` decides which postings are counted for each."),
  lines: z.array(Line).min(2).max(10).describe("The themes of the map, one metro line each."),
  experts: z.array(Job.shape.id).default([]).describe("Ids of recognised experts to take over from the other maps. Add the others with add_expert."),
});
/** What can change on a map that exists. An entry with a known id replaces it. */
export const MapChanges = z.object({
  name: MapInfo.shape.name.optional(), about: MapInfo.shape.about.optional(), not: phrases.optional().describe("Titles with one of these phrases never belong to this map. Replaces the whole list."),
  jobs: z.array(Job.extend({ titles: phrases.min(1) })).default([]).describe("Jobs to add, or to replace when the id exists."), removeJobs: z.array(z.string()).default([]),
  lines: z.array(Line).default([]).describe("Lines to add, or to replace when the id exists."), removeLines: z.array(z.string()).default([]).describe("Only lines without a skill."),
});
export type Job = z.infer<typeof Job>;
export type MapInfo = z.infer<typeof MapInfo>;

export const AI_MAP: MapInfo = { id: "ai", name: "AI", about: "Every job that builds, ships or runs AI.", jobs: ROLES.map((r) => ({ ...r, titles: [] })), not: [] };

/** Which jobs of a map a posting belongs to. AI has its own finer rules, written for its overlapping titles. */
export function sorter(map: MapInfo): Sort {
  if (map.id === AI_MAP.id) return sortAI;
  return (title) => { const t = prepare(title.replace(/[–—]/g, "-")); return matches(t, map.not) ? [] : map.jobs.filter((j) => matches(t, j.titles)).map((j) => j.id); };
}
export const mapDir = (root: string, id: string) => (id === AI_MAP.id ? root : join(root, "maps", id));
export function mapIds(root: string): string[] {
  const dir = join(root, "maps");
  return [AI_MAP.id, ...(existsSync(dir) ? readdirSync(dir).filter((d) => /^[a-z0-9-]+$/.test(d) && existsSync(join(dir, d, "map.json")) && existsSync(join(dir, d, "roadmap.json"))).sort() : [])];
}
