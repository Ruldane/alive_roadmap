import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Sample } from "../src/demand.ts";
import { AI_MAP, sorter } from "../src/maps.ts";
import { baseline, snapshot, trends } from "../src/market.ts";
import { today } from "../src/rules.ts";
import { Atlas, Store } from "../src/store.ts";
import { isDue, nextUpdate, update } from "../src/weekly.ts";
import { People } from "../src/people.ts";
import { FakeModel, postings, roadmap, tempDir, tempStore, testDb } from "./helpers.ts";

const skills = [{ id: "sql", terms: ["sql"] }, { id: "rag", terms: ["=RAG"] }];
/** `share` of 400 postings ask for SQL, spread over 40 companies. */
const count = (on: string, share: number, over: (n: number) => Partial<Sample> = () => ({})) => snapshot(on, Array.from({ length: 400 }, (_, n) => ({ id: `${n}`, company: `C${n % 40}`, title: "t", url: "u", posted: on, roles: ["ai-engineer"], skills: (n * 7) % 400 < share * 400 ? ["sql"] : [], ...over(n) })), skills);
const sql = (...counts: ReturnType<typeof count>[]) => trends(counts, skills).get("sql")!;

test("one count alone shows no movement", () => { const t = sql(count("2026-12-01", 0.3)); assert.deepEqual([t.overall, t.history.length], [null, 1]); });
test("a clear change is a movement, a small one is not", () => {
  assert.equal(sql(count("2026-12-01", 0.2), count("2026-12-29", 0.4)).overall!.moved, "up");
  assert.equal(sql(count("2026-12-01", 0.4), count("2026-12-29", 0.2)).overall!.moved, "down");
  assert.equal(sql(count("2026-12-01", 0.2), count("2026-12-29", 0.24)).overall!.moved, null);
  assert.equal(sql(count("2026-12-01", 0.2), count("2026-12-29", 0.4)).byRole["ai-engineer"]!.moved, "up");
});
test("one company that changes its text moves nothing", () => {
  const big = (n: number) => (n < 100 ? { company: "Big" } : {});
  const before = count("2026-12-01", 0, big), after = count("2026-12-29", 0, (n) => ({ ...big(n), skills: n < 100 ? ["sql"] : [] }));
  const m = sql(before, after).overall!;
  assert.ok(m.to - m.from > 0.2); assert.equal(m.moved, null);
});
test("a board that did not answer, or older postings, move nothing", () => {
  const extra = (n: number) => (n >= 300 ? { company: "Gone", skills: ["sql"] } : { skills: [] });
  const m = sql(count("2026-12-01", 0, extra), count("2026-12-29", 0, (n) => (n >= 300 ? { company: "Other", skills: [] } : { skills: [] }))).overall!;
  assert.deepEqual([m.from, m.to], [0, 0]);
  assert.equal(sql(count("2026-12-01", 0, (n) => (n % 2 ? { posted: "2026-01-01", skills: ["sql"] } : { skills: [] })), count("2026-12-29", 0)).overall!.from, 0);
});
test("changed search words break the comparison and the history", () => {
  const other = trends([count("2026-12-01", 0.2), count("2026-12-29", 0.4)], [{ id: "sql", terms: ["sql", "postgres"] }]).get("sql")!;
  assert.deepEqual([other.overall, other.history], [null, []]);
});
test("the comparison looks about four weeks back, never at the same week", () => {
  assert.equal(baseline(["2026-11-01", "2026-12-01", "2026-12-08", "2026-12-27"], "2026-12-29"), "2026-12-01");
  assert.equal(baseline(["2026-12-26"], "2026-12-29"), undefined);
});

test("a count is kept with every update, and the first one comes from the numbers already there", (t) => {
  const store = tempStore(t);
  assert.deepEqual(store.market().counts, [today()]);
  const old = new Store(tempDir(t));
  writeFileSync(join(old.dir, "postings.json"), JSON.stringify({ ...store.postings(), collected: "2026-12-20" }));
  old.startHistory(); old.startHistory();
  assert.deepEqual(old.market().counts, ["2026-12-20"]);
});
test("too many silent job boards: the old numbers stay", (t) => {
  const store = tempStore(t);
  assert.throws(() => store.savePostings(postings(), { boards: 10, failed: ["a", "b"] }), /did not answer/);
});
test("an update is due after seven days, waits after a failure, and can be switched off", async (t) => {
  const store = tempStore(t), day = 86_400_000, now = Date.parse(`${today()}T12:00:00Z`);
  assert.deepEqual([isDue(store, now), isDue(store, now + 6 * day), isDue(store, now + 7 * day)], [false, false, true]);
  assert.equal(nextUpdate(store), new Date(now + 7 * day).toISOString().slice(0, 10));
  store.changeSettings({ tried: new Date(now + 7 * day).toISOString() });
  assert.deepEqual([isDue(store, now + 7 * day + 3_600_000), isDue(store, now + 8 * day)], [false, true]);
  store.changeSettings({ weekly: false });
  assert.equal(isDue(store, now + 30 * day), false);
});
test("two updates never run together, and a failed one lets the next one in", async (t) => {
  const store = tempStore(t);
  store.claimUpdate();
  await assert.rejects(update([store], null, { readBoards: async () => ({ maps: [postings()], failed: [], boards: 3 }) }), /already running/);
  store.endUpdate();
  await assert.rejects(update([store], null, { readBoards: async () => { throw new Error("offline"); } }), /offline/);
  const [r] = await update([store], null, { readBoards: async () => ({ maps: [postings()], failed: [], boards: 3 }) });
  assert.deepEqual([r.count, r.found], [120, 0]);
});
test("the search for new skills failing does not lose the count, and can be switched off", async (t) => {
  const store = tempStore(t), readBoards = async () => ({ maps: [postings()], failed: [], boards: 3 });
  const [r] = await update([store], new FakeModel({ finds: [] }), { readBoards });
  assert.equal(r.found, 0);
  store.changeSettings({ scout: false });
  const model = new FakeModel();
  await update([store], model, { readBoards });
  assert.equal(model.asked.length, 0);
});

test("each map has its own jobs, skills and profiles", async (t) => {
  const root = tempDir(t), dir = join(root, "maps", "security"), info = { id: "security", name: "Cybersecurity", about: "Defence.", not: ["sales"], jobs: [{ id: "analyst", name: "Analyst", also: "", titles: ["security analyst", "soc"] }] };
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "map.json"), JSON.stringify(info)); writeFileSync(join(dir, "roadmap.json"), JSON.stringify(roadmap));
  const atlas = new Atlas(root, { people: new People(testDb()) }), other = atlas.get("security");
  assert.deepEqual(atlas.ids(), ["ai", "security"]);
  await other.createProfile({ name: "Me", jobs: ["analyst"] });
  assert.deepEqual(await atlas.get().profiles(), []);
  await assert.rejects(async () => atlas.get().createProfile({ name: "Me", jobs: ["analyst"] }), /no job "analyst"/);
  assert.throws(() => atlas.get("../x"), /no map/);
  const sort = sorter(other.info());
  assert.deepEqual([sort("Senior Security Analyst", ""), sort("Security Analyst, Sales", ""), sort("Chef", "")], [["analyst"], [], []]);
  assert.deepEqual(sorter(AI_MAP)("AI Engineer", "AI and LLMs"), ["ai-engineer"]);
});
