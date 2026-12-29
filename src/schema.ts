import { z } from "zod";

const id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, digits and hyphens.").max(60);
const date = z.iso.date();
const line = (max: number) => z.string().trim().min(1).max(max);

export const ROLES = [
  { id: "ai-engineer", name: "AI Engineer", also: "AI developer, LLM engineer, agent engineer, applied AI engineer" },
  { id: "ai-product-engineer", name: "AI Product Engineer", also: "Product engineer, full-stack AI engineer" },
  { id: "forward-deployed-engineer", name: "Forward Deployed Engineer", also: "FDE, deployment engineer" },
  { id: "ai-solutions-architect", name: "AI Solutions Architect", also: "Solutions engineer, applied AI architect" },
  { id: "ml-engineer", name: "Machine Learning Engineer", also: "Applied ML engineer" },
  { id: "ai-infrastructure-engineer", name: "AI Infrastructure Engineer", also: "ML platform, inference and MLOps engineer" },
  { id: "research-engineer", name: "Research Engineer", also: "Research scientist, applied scientist" },
  { id: "data-engineer", name: "Data Engineer for AI", also: "Analytics engineer, data platform engineer" },
  { id: "ai-security-engineer", name: "AI Security Engineer", also: "Safeguards, abuse and red team engineer" },
  { id: "ai-product-manager", name: "AI Product Manager", also: "Technical product manager" },
] as const;

export const Expert = z.object({
  id, name: line(80), why: line(200),
  sites: z.array(z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}(\/[\w./-]*)?$/)).max(12),
  youtube: z.array(z.string().max(60)).max(6),
  udemy: z.string().max(80).optional(),
});
export type Expert = z.infer<typeof Expert>;

export const hasHost = (url: URL, site: string) => {
  const [host, ...path] = site.split("/");
  return url.protocol === "https:" && (url.hostname === host || url.hostname.endsWith(`.${host}`)) && url.pathname.startsWith("/" + path.join("/"));
};

export const Lesson = z.object({
  summary: line(170).describe("One sentence: what this skill is."),
  what: line(520).describe("What it is and what it does."),
  why: line(360).describe("What it is for at work, and why employers ask for it."),
  learn: z.array(line(170)).min(4).max(6).describe("The concrete things to learn, in order."),
  example: z.object({ title: line(90), text: line(520), code: z.string().max(900).optional() }).describe("One small worked example."),
  pitfall: line(260).describe("The mistake people make."),
  check: z.array(line(170)).length(3).describe("Three things you can do once you know it. Each completes: You know it when you can..."),
});
export type Lesson = z.infer<typeof Lesson>;

/** `where` is a heading or a short exact phrase of the page, so that a reader finds the place and the app can check it. */
export const Cover = z.object({ point: z.number().int().min(0).max(5).describe("Position in lesson.learn, from 0."), where: line(160).describe("Where it is taught: a heading or a short phrase copied exactly from the page. For a video or a course: the chapter, or the time.") });
export type Cover = z.infer<typeof Cover>;
export const GITHUB_HISTORY = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/commits\/[\w./-]+$/;
export const ResourceInput = z.object({
  url: z.url({ protocol: /^https$/ }).max(400),
  type: z.enum(["article", "video", "course", "docs"]),
  note: line(170).describe("One sentence: what this resource gives you."),
  cost: z.enum(["free", "paid"]).optional().describe("Only when the page itself shows it."),
  dateSource: z.string().regex(GITHUB_HISTORY).optional().describe("For documentation pages with no date: the GitHub commit history of that page's source file."),
});
export const Coverage = z.object({ covers: z.array(Cover).max(6).default([]).describe("The points of \"What to learn\" that this resource really teaches, not only names."), more: z.boolean().default(false).describe("True for deeper reading, beyond the points of the lesson.") });
export type ResourceInput = z.infer<typeof ResourceInput>;

export const Resource = ResourceInput.extend({
  covers: z.array(Cover).max(6).optional(), more: z.boolean().optional(),
  title: line(200), expert: id, author: line(120).optional(),
  published: date.optional(), updated: date.optional(),
  views: z.number().int().nonnegative().optional(), minutes: z.number().int().positive().optional(),
  reviews: z.number().int().nonnegative().optional(), rating: z.number().min(0).max(5).optional(),
  checked: z.object({ on: date, how: z.enum(["automatic", "browser"]), dateFrom: line(120), ok: z.boolean(), problem: z.string().max(200).optional() }),
}).refine((r) => r.published || r.updated, "A resource needs a date read on the page.");
export type Resource = z.infer<typeof Resource>;

export const Skill = z.object({
  id, name: line(60), line: id,
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]).describe("1 start here, 2 working level, 3 specialist"),
  terms: z.array(line(60)).min(1).max(40).describe("Plain phrases that show a job posting asks for this skill. '=RAG' is case sensitive, 'deploy*' matches any ending."),
  prereqs: z.array(id).max(6), lesson: Lesson, resources: z.array(Resource).max(16),
  added: date, updated: date,
});
export type Skill = z.infer<typeof Skill>;

/** The points that no working source teaches. The map must keep this empty for every skill. */
export const gaps = (s: Pick<Skill, "lesson" | "resources">) => s.lesson.learn.flatMap((text, point) => (s.resources.some((r) => r.checked.ok && !r.more && r.covers?.some((c) => c.point === point)) ? [] : [{ point, text }]));

export const Line = z.object({ id, name: line(40), about: line(140) });
export type Line = z.infer<typeof Line>;

export const Roadmap = z.object({ lines: z.array(Line).min(1), skills: z.array(Skill) }).superRefine((r, ctx) => {
  const lines = new Set(r.lines.map((l) => l.id)), skills = new Map(r.skills.map((s) => [s.id, s]));
  if (skills.size !== r.skills.length) ctx.addIssue({ code: "custom", message: "Two skills have the same id." });
  const done = new Set<string>();
  const walk = (id: string, path: string[]): void => {
    if (path.includes(id)) { ctx.addIssue({ code: "custom", message: `Prerequisites go in a circle: ${[...path.slice(path.indexOf(id)), id].join(" > ")}.` }); return; }
    if (done.has(id)) return;
    for (const p of skills.get(id)?.prereqs ?? []) if (skills.has(p)) walk(p, [...path, id]);
    done.add(id);
  };
  for (const s of r.skills) {
    if (!lines.has(s.line)) ctx.addIssue({ code: "custom", message: `${s.id}: there is no line called "${s.line}". Lines: ${[...lines].join(", ")}.` });
    for (const p of s.prereqs) if (!skills.has(p)) ctx.addIssue({ code: "custom", message: `${s.id}: the prerequisite "${p}" is not on the map.` });
    walk(s.id, []);
  }
});
export type Roadmap = z.infer<typeof Roadmap>;

/** "proven" is never typed in by hand: it comes from a reviewed project, or from a level validated in Tremplin. */
export const Status = z.enum(["proven", "known", "learning", "unmarked"]);
export type Status = z.infer<typeof Status>;
