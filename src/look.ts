// The look of the page for one person: light, dark or like the computer, and the colours they chose for lines.
// It is kept with the person, so an assistant can change it and an open page follows at once.
import { z } from "zod";
import { distance, firstColor, shown, tooPale } from "../public/js/colors.js";
import { PROJECTS, type Projects } from "./projects.ts";
import { parse, RoadmapError } from "./store.ts";

export const MODES = ["light", "dark", "system"] as const;
/** `lines`: "ai/agents" or "projects/<project>/<line>", with the colour chosen for the light look. */
export type Look = { mode: (typeof MODES)[number] | null; lines: Record<string, string> };
export const NewLook = z.object({
  mode: z.enum(MODES).optional().describe("light, dark, or system to follow the computer."),
  lines: z.array(z.object({
    line: z.string().min(3).max(140).describe("Key from get_look: \"ai/agents\", or \"projects/<project>/<line>\"."),
    color: z.string().trim().toLowerCase().regex(/^#[0-9a-f]{6}$/, "Write a colour as # and six digits, such as #00814f.").nullable().describe("\"#00814f\". Null gives the line its first colour back."),
  })).max(60).optional(),
  reset: z.boolean().optional().describe("true gives every line its first colour back, before `lines` is applied."),
});
export type Line = { line: string; name: string; color: string; in_the_dark: string; chosen: boolean };
const NEAR = 0.1;

export class Looks {
  private projects: Projects;
  constructor(projects: Projects) { this.projects = projects; }
  private get people() { return this.projects.atlas.people; }

  /** Everybody's, for the page. */
  async all(): Promise<Map<string, Look>> { return new Map((await this.people.db.query("select person, data from looks")).map((r) => [r.person, r.data])); }
  async of(person: string): Promise<Look> { return (await this.people.db.query("select data from looks where person = $1", [person]))[0]?.data ?? { mode: null, lines: {} }; }

  /** Every line this person sees, map by map: their fields and their projects. A colour can also be chosen on a field where they have no job. */
  async lines(person: string, look?: Look): Promise<Map<string, Line[]>> {
    const { lines } = look ?? await this.of(person), named = (place: string, map: string, all: { id: string; name: string }[]) => all.map((l, i): Line => { const line = `${place}/${l.id}`, color = lines[line] ?? firstColor(l.id, i, map); return { line, name: l.name, color, in_the_dark: shown(color, true), chosen: line in lines }; });
    return new Map([
      ...this.projects.atlas.all().map((s) => [s.info().id, named(s.info().id, s.info().id, s.roadmap().lines)] as const),
      ...(await this.projects.list(person)).map((p) => [`${PROJECTS}/${p.id}`, named(`${PROJECTS}/${p.id}`, "project", p.lines)] as const),
    ]);
  }
  /** `notes`: two lines of one map that are easy to mix up. It is said, not refused: the person decides. */
  async change(person: string, input: unknown): Promise<{ look: Look; changed: Line[]; notes: string[] }> {
    const v = parse(NewLook, input), { id } = await this.people.find(person), known = new Set([...(await this.lines(id)).values()].flat().map((l) => l.line));
    if (v.mode === undefined && !v.lines?.length && !v.reset) throw new RoadmapError("Say what to change: the mode, the colour of a line, or a reset.");
    for (const { line, color } of v.lines ?? []) {
      if (!known.has(line)) throw new RoadmapError(`There is no line "${line}". get_look lists them.`);
      if (color && tooPale(color)) throw new RoadmapError(`${color} is too pale: the line would melt into the light map. Choose a stronger colour.`);
    }
    const look = await this.people.db.tx(async (q) => {
      await q("select id from people where id = $1 for update", [id]); // two programs may write
      const now: Look = (await q("select data from looks where person = $1", [id]))[0]?.data ?? { mode: null, lines: {} };
      const lines = v.reset ? {} : Object.fromEntries(Object.entries(now.lines).filter(([k]) => known.has(k))); // a line that is gone takes its colour with it
      for (const { line, color } of v.lines ?? []) if (color) lines[line] = color; else delete lines[line];
      const next: Look = { mode: v.mode ?? now.mode, lines };
      await q("insert into looks (person, data) values ($1, $2) on conflict (person) do update set data = excluded.data", [id, JSON.stringify(next)]);
      await q("select pg_notify('roadmap', 'people')");
      return next;
    });
    const maps = await this.lines(id, look), asked = new Set(v.lines?.map((l) => l.line)), changed = [...maps.values()].flat().filter((l) => asked.has(l.line)), notes: string[] = [];
    for (const all of maps.values()) for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) if ([a, b].some((l) => l.chosen && asked.has(l.line)) && distance(a.color, b.color) < NEAR) notes.push(`"${a.name}" and "${b.name}" now look almost the same on this map.`);
    return { look, changed, notes };
  }
}
