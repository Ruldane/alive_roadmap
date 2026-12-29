// The Postgres database in Docker. Only people.ts, projects.ts, articles.ts, openings.ts, session.ts, teachback.ts and letter.ts write SQL.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { RoadmapError } from "./store.ts";

export type Row = Record<string, any>;
export type Query = (sql: string, params?: unknown[]) => Promise<Row[]>;
export interface Db {
  query: Query;
  /** Everything inside is kept, or nothing is. */
  tx<T>(run: (query: Query) => Promise<T>): Promise<T>;
  /** Calls back when another program writes. */
  listen(heard: (what: string) => void): Promise<void>;
  close(): Promise<void>;
}

const SCHEMA = `
create table if not exists people (
  id text primary key, name text not null, created date not null default current_date, deleted timestamptz);
create unique index if not exists people_name on people (lower(name)) where deleted is null;
create table if not exists roadmaps (
  person text not null references people(id), map text not null, data jsonb not null, changed timestamptz not null default now(), primary key (person, map));
create table if not exists roadmap_history (
  person text not null, map text not null, day date not null default current_date, data jsonb not null, primary key (person, map, day));
create table if not exists articles (
  id bigint generated always as identity primary key, map text not null, goal text not null, url text not null, title text not null, by_name text not null, published date not null,
  minutes int, about text not null, why text not null, skills text[] not null default '{}', found date not null default current_date, unique (map, goal, url));
create index if not exists articles_newest on articles (map, found desc, id desc);
create table if not exists reads (
  person text not null references people(id), article bigint not null references articles(id) on delete cascade, on_day date not null default current_date, primary key (person, article));
create table if not exists searches (
  map text not null, goal text not null, day date not null default current_date, started timestamptz not null default now(), ended timestamptz, found int, problem text, primary key (map, goal, day));
create table if not exists projects (
  person text not null references people(id), id text not null, data jsonb not null, created timestamptz not null default now(), deleted timestamptz, primary key (person, id));
create table if not exists openings (
  id bigint generated always as identity primary key, person text not null references people(id), map text not null, job text not null, url text not null, title text not null, company text not null,
  place text not null, salary text not null, source text not null, posted timestamptz not null, found date not null default current_date, body text not null, hidden boolean not null default false, sent jsonb not null default '{}', unique (person, url));
create unique index if not exists openings_once on openings (person, lower(company), lower(title));
create table if not exists sessions (
  id bigint generated always as identity primary key, person text not null references people(id), day date not null, data jsonb not null);
create index if not exists sessions_newest on sessions (person, id desc);
create table if not exists explanations (
  id bigint generated always as identity primary key, person text not null references people(id), station text not null, day date not null, data jsonb not null);
create index if not exists explanations_newest on explanations (person, station, id desc);
create table if not exists letters (
  id bigint generated always as identity primary key, person text not null references people(id), day date not null, data jsonb not null, unique (person, day));
create table if not exists looks (person text primary key references people(id), data jsonb not null);
create table if not exists linked (only_one boolean primary key default true check (only_one), person text not null references people(id));
create table if not exists imported (what text primary key, at timestamptz not null default now());
`;
/** The tables are made on first use, by whichever program comes first. */
export const prepare = (tx: Db["tx"]) => tx(async (q) => {
  await q("select pg_advisory_xact_lock(7264)");
  for (const part of SCHEMA.split(";\n")) if (part.trim()) await q(part);
});

export const DB_DOWN = "The profiles are in a database that is not running. Open Docker Desktop, wait until it is ready, then try again. The general map works without it.";
const OFFLINE = /ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EPIPE|timeout|terminat|starting up|shutting down|Connection/i;
/** Only a plain message leaves this file: the driver's own errors can hold the address and its password. */
const plain = (e: unknown): never => {
  if (e instanceof RoadmapError) throw e;
  const { code = "", message = "" } = e as { code?: string; message?: string };
  if (OFFLINE.test(`${code} ${message}`) || (e as { errors?: unknown }).errors) throw new RoadmapError(DB_DOWN);
  if (code === "28P01") throw new RoadmapError("The database refused the password. Check ROADMAP_DB_PASSWORD in the .env file.");
  throw e;
};

// A date stays the text it is: turning it into a Date would move it by a time zone.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, Number);

export class Postgres implements Db {
  private pool: pg.Pool;
  private url: string;
  private ready?: Promise<void>;
  private ears?: pg.Client;
  private closed = false;
  constructor(url: string) {
    this.url = url;
    this.pool = new pg.Pool({ connectionString: url, max: 6, connectionTimeoutMillis: 4000, idleTimeoutMillis: 30_000, allowExitOnIdle: true });
    this.pool.on("error", () => {}); // an idle connection that drops is replaced at the next question
  }
  private open() { return (this.ready ??= prepare((run) => this.raw(run)).catch((e) => { this.ready = undefined; return plain(e); })); }
  private async raw<T>(run: (q: Query) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query("begin");
      const out = await run(async (sql, params) => (await c.query(sql, params)).rows);
      await c.query("commit");
      return out;
    } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
  }
  query: Query = async (sql, params) => { await this.open(); try { return (await this.pool.query(sql, params)).rows; } catch (e) { return plain(e); } };
  async tx<T>(run: (q: Query) => Promise<T>): Promise<T> { await this.open(); try { return await this.raw(run); } catch (e) { return plain(e); } }
  async listen(heard: (what: string) => void) {
    const again = () => { if (!this.closed) setTimeout(() => void this.listen(heard), 5000).unref(); };
    const c = new pg.Client({ connectionString: this.url, connectionTimeoutMillis: 4000 });
    let over = false;
    const ended = () => { if (over) return; over = true; c.end().catch(() => {}); again(); };
    c.on("error", ended).on("end", ended).on("notification", (n) => heard(n.payload ?? ""));
    try { await c.connect(); await c.query("listen roadmap"); this.ears = c; } catch { ended(); }
  }
  async close() { this.closed = true; await this.ears?.end().catch(() => {}); await this.pool.end(); }
}

export const databaseUrl = (env: NodeJS.ProcessEnv) => env.DATABASE_URL || `postgres://roadmap:${encodeURIComponent(env.ROADMAP_DB_PASSWORD || "roadmap")}@127.0.0.1:${env.ROADMAP_DB_PORT || 5435}/roadmap`;

/** Starts the database when Docker is there. Says whether it worked; never throws. */
const docker = (...args: string[]): Promise<boolean> => new Promise((done) => execFile("docker", args, { cwd: fileURLToPath(new URL("..", import.meta.url)), windowsHide: true, timeout: 180_000 }, (e) => done(!e)));
export const startDatabase = () => docker("compose", "up", "-d", "--wait");
/** For the daily run, when nobody is there to open Docker Desktop. */
export const wakeDatabase = async () => (await startDatabase()) || ((await docker("desktop", "start")) && (await startDatabase()));
