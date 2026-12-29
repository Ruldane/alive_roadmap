// The people and their roadmaps. One person has one roadmap on each map: Robin can follow the AI map and the security map.
import { isDeepStrictEqual } from "node:util";
import type { Db, Query } from "./db.ts";
import { blank, upgraded, type Marked, type NewRoadmap, type Profile, type Route } from "./profiles.ts";
import { today } from "./rules.ts";
import { RoadmapError, slug } from "./store.ts";

/** `linked`: Tremplin and Resume Studio on this computer are theirs. One person at most. */
export type Person = { id: string; name: string; created: string; maps: string[]; linked: boolean };
const GONE = "This profile no longer exists.";
const tell = (q: Query, what: string) => q("select pg_notify('roadmap', $1)", [what]);
const taken = (e: unknown, name: string): never => { if ((e as { code?: string }).code === "23505") throw new RoadmapError(`There is already a profile called "${name}".`); throw e; };

export class People {
  db: Db;
  constructor(db: Db) { this.db = db; }

  async list(): Promise<Person[]> {
    return (await this.db.query(`select p.id, p.name, p.created, coalesce(array_agg(r.map order by r.map) filter (where r.map is not null), '{}') as maps,
      exists (select 1 from linked l where l.person = p.id) as linked
      from people p left join roadmaps r on r.person = p.id where p.deleted is null group by p.id order by p.created, p.name`)) as Person[];
  }
  /** By id or by name. Without either, the only person there is. */
  async find(ref?: string): Promise<Person> {
    const all = await this.list(), names = all.map((p) => p.name).join(", ");
    if (!all.length) throw new RoadmapError("There is no profile yet. Create one first: the general map holds no personal marks.");
    if (!ref && all.length > 1) throw new RoadmapError(`Say which profile. Profiles: ${names}.`);
    const found = ref ? all.find((p) => p.id === ref) ?? all.find((p) => p.name.toLowerCase() === ref.trim().toLowerCase()) : all[0];
    if (!found) throw new RoadmapError(`There is no profile "${ref}". Profiles: ${names}.`);
    return found;
  }
  async create(name: string): Promise<Person> {
    return this.db.tx(async (q) => {
      const ids = new Set((await q("select id from people")).map((r) => r.id)), live = (await q("select count(*)::int as n from people where deleted is null"))[0].n;
      if (live >= 30) throw new RoadmapError("Thirty profiles is the limit. Delete one first.");
      const base = slug(name) || "profile";
      let id = base;
      for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
      await q("insert into people (id, name) values ($1, $2)", [id, name]).catch((e) => taken(e, name));
      await tell(q, "people");
      return { id, name, created: today(), maps: [], linked: false };
    });
  }
  async rename(id: string, name: string) {
    const rows = await this.db.tx(async (q) => { const r = await q("update people set name = $2 where id = $1 and deleted is null returning id", [id, name]).catch((e) => taken(e, name)); await tell(q, "people"); return r; });
    if (!rows.length) throw new RoadmapError(GONE);
  }
  /** Hidden, not erased: its roadmaps stay in the database. */
  async remove(id: string) {
    const rows = await this.db.tx(async (q) => { const r = await q("update people set deleted = now() where id = $1 and deleted is null returning id", [id]); await tell(q, "people"); return r; });
    if (!rows.length) throw new RoadmapError(GONE);
  }

  /** The two other apps belong to one human, so linking somebody unlinks the one before. */
  async link(id: string, on: boolean) {
    const p = await this.find(id);
    await this.db.tx(async (q) => { await q("delete from linked where $1 or person = $2", [on, p.id]); if (on) await q("insert into linked (person) values ($1)", [p.id]); await tell(q, "people"); });
  }

  /** Everyone who has a roadmap on this map. */
  async on(map: string): Promise<Profile[]> {
    return (await this.db.query("select p.id, p.name, r.data from roadmaps r join people p on p.id = r.person where r.map = $1 and p.deleted is null order by p.created, p.name", [map])).map((r) => ({ ...upgraded(r.data), id: r.id, name: r.name }));
  }
  async start(id: string, map: string, v: NewRoadmap): Promise<Profile> {
    const p = await this.find(id), { id: _, name: __, ...data } = blank(p.id, { ...v, name: p.name }, today());
    await this.db.tx(async (q) => {
      const made = await q("insert into roadmaps (person, map, data) values ($1, $2, $3) on conflict do nothing returning person", [p.id, map, JSON.stringify(data)]);
      if (!made.length) throw new RoadmapError(`${p.name} already has a roadmap on this map.`);
      await tell(q, map);
    });
    return { id: p.id, name: p.name, ...data };
  }
  /** Every change goes through here. The row is held during the change, so none is lost when two programs write. */
  async change<T>(id: string, map: string, change: (p: Profile) => T): Promise<T> {
    return this.db.tx(async (q) => {
      const [row] = await q("select p.name, r.data from roadmaps r join people p on p.id = r.person where r.person = $1 and r.map = $2 and p.deleted is null for update of r", [id, map]);
      if (!row) throw new RoadmapError(GONE);
      const p: Profile = { ...upgraded(structuredClone(row.data)), id, name: row.name }, out = change(p), { id: _, name: __, ...data } = p;
      // A round that finds nothing new must not wake up the open pages.
      if (isDeepStrictEqual(JSON.parse(JSON.stringify(data)), row.data)) return out;
      // The first change of a day keeps the version from before it.
      await q("insert into roadmap_history (person, map, data) values ($1, $2, $3) on conflict do nothing", [id, map, JSON.stringify(row.data)]);
      await q("update roadmaps set data = $3, changed = now() where person = $1 and map = $2", [id, map, JSON.stringify(data)]);
      await tell(q, map);
      return out;
    });
  }

  /** Before the database there was one progress file. Its marks become a first profile, once; the file is left alone. */
  async importProgress(map: string, old: { status?: Record<string, { is: Marked; on: string }>; route?: Omit<Route, "from"> | null } | null) {
    if (!old || (!Object.keys(old.status ?? {}).length && !old.route)) return;
    const first = await this.db.tx(async (q) => (await q("insert into imported (what) values ('progress') on conflict do nothing returning what")).length > 0);
    if (!first) return;
    const p = await this.create((await this.list()).some((x) => x.name === "My map") ? "My first map" : "My map");
    await this.start(p.id, map, { jobs: [], hoursPerWeek: old.route?.hoursPerWeek ?? 8, about: "" });
    await this.change(p.id, map, (x) => {
      x.status = Object.fromEntries(Object.entries(old.status ?? {}).map(([id, m]) => [id, { ...m, from: "you" as const }]));
      if (old.route) x.jobs = [{ id: old.route.role, added: today(), route: { ...old.route, from: "job" } }];
    });
  }
}
