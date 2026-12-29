import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Ask, Model } from "../src/claude.ts";
import { DB_DOWN, prepare, type Db, type Query, type Row } from "../src/db.ts";
import type { Posting } from "../src/jobs.ts";
import { People } from "../src/people.ts";
import { monthsAgo, today } from "../src/rules.ts";
import { RoadmapError, Store } from "../src/store.ts";
import type { Evidence } from "../src/verify.ts";

export const lesson = (over = {}) => ({
  summary: "Say what a thing is.", what: "It is a thing that does something.", why: "Teams need it to ship.",
  learn: ["one", "two", "three", "four"], example: { title: "A case", text: "This happens." }, pitfall: "Doing it badly.", check: ["do one", "do two", "do three"], ...over,
});
const skill = (id: string, name: string, line: string, terms: string[], prereqs: string[] = [], level: 1 | 2 | 3 = 1) => ({ id, name, line, level, terms, prereqs, lesson: lesson(), resources: [], added: "2026-01-02", updated: "2026-01-02" });
export const roadmap = {
  lines: [{ id: "base", name: "Base", about: "The ground." }, { id: "agents", name: "Agents", about: "Loops." }],
  skills: [skill("python", "Python", "base", ["python"]), skill("rag", "RAG", "agents", ["=RAG", "retrieval augmented"], ["python"], 2), skill("evals", "Evals", "agents", ["evals", "evaluat*"], ["rag"], 2)],
};
/** The map of a small project: one station of the AI map, two of its own. */
export const drawing = (over = {}) => ({ summary: "First listen, then answer.", lines: [{ id: "talk", name: "Talk" }, { id: "know", name: "Know" }], stations: [
  { name: "Answer", line: "know", needs: ["Greet", "rag"], hours: 6, why: "To be right.", lesson: ownLesson }, { name: "RAG", line: "know", hours: 5, why: "To search.", from: "ai/rag" }, { name: "Greet", line: "talk", hours: 2, why: "To start.", lesson: ownLesson },
], ...over });
const { why: _, ...ownLesson } = lesson();
export const experts = [
  { id: "ada", name: "Ada", why: "Wrote the reference book.", sites: ["ada.dev"], youtube: ["AdaTeaches"], udemy: "Ada L." },
  { id: "bob", name: "Bob", why: "Made the tool.", sites: ["bob.github.io/book"], youtube: [] },
];
export const posting = (n: number, text: string, over: Partial<Posting> = {}): Posting => ({ id: `p${n}`, company: `Company ${n % 20}`, title: "AI Engineer", url: `https://jobs.example.com/${n}`, posted: today(), roles: ["ai-engineer"], text, ...over });
/** 120 postings: all ask for Python, half for RAG, one in four for evals. */
export const postings = () => Array.from({ length: 120 }, (_, n) => posting(n, `You will write Python.${n % 2 ? " Build RAG systems." : ""}${n % 4 === 0 ? " Run evaluations." : ""} Own GraphQL services.`));

export const page = (url: string, over: Partial<Evidence> = {}): Evidence => ({ url, status: 200, title: "A page", published: monthsAgo(3), dateFrom: "page metadata", ...over });

export function tempDir(t: TestContext, filled = true) {
  const dir = mkdtempSync(join(tmpdir(), "roadmap-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  if (filled) { writeFileSync(join(dir, "roadmap.json"), JSON.stringify(roadmap)); writeFileSync(join(dir, "experts.json"), JSON.stringify(experts)); }
  return dir;
}
/** A real Postgres inside the test process. It is slow to start, so a test file keeps one and empties it. */
let shared: Promise<PGlite> | undefined;
export function testDb(): Db {
  const start = async () => {
    const pg = await (shared ??= PGlite.create());
    await pg.exec("drop schema public cascade; create schema public;");
    await prepare((run) => pg.transaction((tx) => run(async (sql, params) => (await tx.query(sql, params, options)).rows as Row[])));
    return pg;
  };
  let ready: Promise<PGlite> | undefined;
  const open = () => (ready ??= start());
  return {
    query: async (sql, params) => (await (await open()).query(sql, params, options)).rows as Row[],
    tx: async <T>(run: (q: Query) => Promise<T>) => (await open()).transaction((tx) => run(async (sql, params) => (await tx.query(sql, params, options)).rows as Row[])) as Promise<T>,
    listen: async (heard) => { await (await open()).listen("roadmap", heard); },
    close: async () => {},
  };
}
const options = { parsers: { 1082: (v: string) => v, 20: Number } };
/** The database is off, as when Docker is closed. */
export const deadDb = (): Db => { const no = async (): Promise<never> => { throw new RoadmapError(DB_DOWN); }; return { query: no, tx: no, listen: async () => {}, close: async () => {} }; };
export function tempStore(t: TestContext, look: (url: string) => Evidence = (u) => page(u), db = testDb()) {
  const store = new Store(tempDir(t), { look: async (u) => look(u), people: new People(db) });
  store.savePostings(postings(), { boards: 3, failed: [] });
  return store;
}
/** Answers with prepared values, in order, and remembers what it was asked. */
export class FakeModel implements Model {
  spent = 0; asked: Ask[] = [];
  private answers: unknown[];
  constructor(...answers: unknown[]) { this.answers = answers; }
  async text(ask: Ask, onText?: (t: string) => void) { this.asked.push(ask); const a = String(this.answers.shift()); onText?.(a); return a; }
  async json<T>(ask: Ask, schema: { parse(v: unknown): T }) { this.asked.push(ask); return schema.parse(this.answers.shift()); }
}
