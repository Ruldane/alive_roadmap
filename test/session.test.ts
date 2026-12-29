import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Articles } from "../src/articles.ts";
import { ModelError } from "../src/claude.ts";
import { startRoadmap } from "../src/coach.ts";
import { People } from "../src/people.ts";
import { Projects } from "../src/projects.ts";
import { today } from "../src/rules.ts";
import { Sessions, steps } from "../src/session.ts";
import { Atlas } from "../src/store.ts";
import { drawing, FakeModel, lesson, postings, tempDir, testDb } from "./helpers.ts";

async function open(t: TestContext) {
  const atlas = new Atlas(tempDir(t), { people: new People(testDb()) }), store = atlas.get();
  store.savePostings(postings(), { boards: 3, failed: [] });
  const me = (await startRoadmap(atlas, "ai", { name: "Robin", jobs: ["ai-engineer", "ai-product-engineer"] })).id, projects = new Projects(atlas), articles = new Articles(atlas.people.db);
  await store.changeProfile(me, (p) => { for (const j of p.jobs) j.route = { role: j.id, from: "job", hoursPerWeek: 8, made: today(), by: "demand", summary: "x", stops: ["python", "rag", "evals"].map((skill) => ({ skill, hours: 5, why: "x" })) }; });
  const article = async (minutes: number | null, skill: string, url: string) => (await atlas.people.db.query("insert into articles (map, goal, url, title, by_name, published, minutes, about, why, skills) values ('ai', 'job:ai-engineer', $1, 'A piece', 'Ada', current_date, $2, 'About it.', 'x', $3) returning id", [url, minutes, [skill]]))[0].id as number;
  return { atlas, store, me, projects, articles, article, sessions: new Sessions(projects, articles) };
}
const cut = (left: string[], minutes: number) => steps({ learn: lesson().learn, left, lesson: lesson(), sourcesOf: () => [] }, minutes).map((s) => [s.kind, s.minutes]);

test("the steps fill the time exactly, and the check waits for the last point", () => {
  const all = lesson().learn;
  assert.deepEqual([cut(all, 15), cut(all, 30), cut(all, 45)], [[["learn", 15]], [["learn", 30]], [["learn", 23], ["learn", 22]]]);
  assert.deepEqual(cut(["four"], 60), [["learn", 30], ["try", 25], ["check", 5]]); assert.deepEqual(cut([], 30), [["try", 20], ["check", 10]]);
  for (const left of [all, all.slice(2), ["four"], []]) for (let m = 10; m <= 180; m++) { const x = cut(left, m); assert.equal(x.reduce((n, [, k]) => n + Number(k), 0), m, `${m} minutes, ${left.length} points`); assert.ok(x.every(([, k]) => Number(k) > 0)); }
});
test("one station serves every goal that needs it, and what was learnt does not come back", async (t) => {
  const { store, me, sessions } = await open(t), [first] = await sessions.choices(me);
  assert.deepEqual([first.key, first.goals, first.left.length], ["ai/python", ["AI Engineer", "AI Product Engineer"], 4]); assert.match(first.why, /one session counts for all of them/);
  const s = await sessions.plan(me, { minutes: 45 });
  assert.deepEqual([s.key, s.by, s.steps.map((x) => x.text)], ["ai/python", "app", ["one", "two"]]);
  await sessions.mark(me, s.id, 0, true);
  assert.deepEqual((await sessions.plan(me, { minutes: 45 })).steps.map((x) => x.text), ["two", "three"]);
  assert.match((await sessions.choices(me))[0].why, /You worked on it today: 1 of 4 points are done/);
  await sessions.mark(me, s.id, 0, false);
  assert.equal((await sessions.choices(me))[0].left.length, 4, "a tick taken back brings the point back");
  assert.equal((await store.profile(me)).status.python, undefined, "a session never marks a station");
  await store.setStatus(me, "python", "known");
  assert.equal((await sessions.choices(me))[0].key, "ai/rag");
});
test("something else changes the station without a trace, and two sessions in a row make room for another", async (t) => {
  const { me, sessions } = await open(t), other = () => sessions.plan(me, { minutes: 30 }, { other: true }), a = await sessions.plan(me, { minutes: 30 }), b = await other();
  assert.deepEqual([a.key, b.key, (await sessions.list(me)).length], ["ai/python", "ai/rag", 1]);
  assert.equal((await other()).key, "ai/python", "after the last choice, it starts again");
  for (let n = 0; n < 2; n++) { const s = await sessions.plan(me, { minutes: 15, station: "ai/python" }); await sessions.mark(me, s.id, 0, true); }
  assert.equal((await sessions.plan(me, { minutes: 15 })).key, "ai/rag");
  assert.equal((await sessions.list(me)).length, 3);
  const all = await sessions.plan(me, { minutes: 90, station: "ai/rag" });
  for (const n of all.steps.keys()) await sessions.mark(me, all.id, n, true);
  const last = (await sessions.choices(me)).at(-1)!;
  assert.deepEqual([last.key, last.left], ["ai/rag", []], "learnt and checked, it waits for the person at the end of the list");
});
test("a project gives its next open station, with its own sources", async (t) => {
  const { atlas, me, projects, sessions } = await open(t), p = await projects.create(me, { description: "A robot that greets people." });
  await projects.draw(me, p.id, drawing());
  await projects.change(me, p.id, (x) => { x.stations.find((s) => s.id === "greet")!.links.push({ url: "https://a.example.com/x", title: "How to greet", type: "article", by: "A", note: "n", date: null, added: today(), from: "claude" }); });
  const all = await sessions.choices(me), keys = all.map((c) => c.key);
  assert.ok(keys.includes(`projects/${p.id}/greet`) && !keys.some((k) => k.endsWith("/answer")), "what waits for another station is not a choice");
  assert.ok(all.find((c) => c.key === "ai/rag")!.goals.includes(p.name), "a station of a field map is the same one everywhere");
  const s = await sessions.plan(me, { minutes: 45, station: `projects/${p.id}/greet`, why: "You wanted to start this project." });
  assert.deepEqual([s.by, s.why, s.steps[0].sources?.map((x) => x.title), s.steps[1].sources], ["claude", "You wanted to start this project.", ["How to greet"], []]);
  const other = (await atlas.people.create("Other")).id;
  await assert.rejects(sessions.mark(other, s.id, 0, true), /no longer exists/); await assert.rejects(sessions.mark(me, s.id, 9, true), /numbered from 0/);
  await assert.rejects(sessions.plan(other, { minutes: 30 }), /Add a job or a project/); await assert.rejects(sessions.plan(me, { minutes: 5 }), /between 10 and 180/); await assert.rejects(sessions.plan(me, { minutes: 30, station: "ai/ghost" }), /not one of the choices/);
});
test("an article comes with it only when its length is known and fits, and ticking it marks it as read", async (t) => {
  const { me, sessions, article, articles } = await open(t);
  await article(null, "python", "https://a.example.com/1"); await article(40, "python", "https://a.example.com/2");
  assert.ok(!(await sessions.plan(me, { minutes: 60 })).steps.some((x) => x.kind === "read"));
  const about = await article(8, "python", "https://a.example.com/3"); await article(5, "evals", "https://a.example.com/4");
  const s = await sessions.plan(me, { minutes: 60 }), last = s.steps.at(-1)!;
  assert.deepEqual([last.article?.id, last.minutes, s.steps.reduce((n, x) => n + x.minutes, 0)], [about, 8, 60]);
  assert.ok(!(await sessions.plan(me, { minutes: 15 })).steps.some((x) => x.kind === "read"), "not in a very short session");
  const again = await sessions.plan(me, { minutes: 60 }); await sessions.mark(me, again.id, again.steps.length - 1, true);
  assert.ok((await articles.list("ai", { person: me, goals: ["job:ai-engineer"] })).find((a) => a.id === about)?.read);
});
test("with a key Claude chooses from the list, and a bad answer or no credit never stops the session", async (t) => {
  const { me, sessions } = await open(t), want = { station: "ai/rag", why: "It serves your two jobs, and you have the time." }, plan = (model: FakeModel) => sessions.plan(me, { minutes: 30 }, { model });
  const good = new FakeModel(want), s = await plan(good);
  assert.deepEqual([s.key, s.by, s.why], ["ai/rag", "claude", want.why]); assert.match(good.asked[0].user as string, /ai\/python \| Python \| AI Engineer, AI Product Engineer \| 4 of 4/);
  assert.deepEqual([(await plan(new FakeModel({ ...want, station: "ai/ghost" }))).by], ["app"]);
  const poor = new FakeModel(); poor.json = async () => { throw new ModelError("credit"); };
  assert.deepEqual([(await plan(poor)).key, (await plan(poor)).by], ["ai/python", "app"]);
});
