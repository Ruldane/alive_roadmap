// Several jobs in one roadmap, and the rule that keeps a job on the right map: real postings carry its title.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Articles } from "../src/articles.ts";
import { followJob, planRoute, startRoadmap } from "../src/coach.ts";
import { findArticles, MAX_TARGETS, ownerOf, ownJobGoal, targets, type Run } from "../src/daily.ts";
import { People } from "../src/people.ts";
import { upgraded } from "../src/profiles.ts";
import { Atlas } from "../src/store.ts";
import { titled } from "../src/titles.ts";
import { Projects } from "../src/projects.ts";
import { drawing, page, posting, roadmap, tempDir, testDb } from "./helpers.ts";

/** An AI map, and a kitchen map with its own postings. Forty AI titles say "Full Stack", and those never ask for evals. */
function open(t: TestContext) {
  const dir = tempDir(t), kitchen = join(dir, "maps", "kitchen");
  mkdirSync(kitchen, { recursive: true });
  writeFileSync(join(kitchen, "map.json"), JSON.stringify({ id: "kitchen", name: "Kitchen", about: "Food.", not: [], jobs: [{ id: "chef", name: "Chef", also: "", titles: ["chef"] }] }));
  writeFileSync(join(kitchen, "roadmap.json"), JSON.stringify(roadmap));
  const atlas = new Atlas(dir, { people: new People(testDb()), look: async (u) => page(u) });
  atlas.get().savePostings(Array.from({ length: 120 }, (_, n) => posting(n, `Write Python.${n % 2 ? " Build RAG." : ""}${n >= 40 ? " Run evals." : ""}`, n < 40 ? { title: n % 2 ? "Full-Stack AI Engineer" : "AI Software Developer, Full Stack" } : {})), { boards: 3, failed: [] });
  atlas.get("kitchen").savePostings(Array.from({ length: 120 }, (_, n) => posting(n, "Cook. Python.", { title: "Line Cook", roles: ["chef"] })), { boards: 3, failed: [] });
  return atlas;
}
test("a title is read whatever its order, its spelling or its seniority", () => {
  const full = titled("Full-Stack Developer");
  assert.deepEqual(["Senior Fullstack Engineer", "Software Engineer, Full Stack", "Full Stack Designer", "Stack Engineer"].map(full), [true, true, false, false]);
  assert.deepEqual([titled("Cook")("Cookie Policy Engineer"), titled("Senior")("Senior Engineer"), titled("Ingénieur full stack")("Full-Stack Engineer")], [false, false, true]);
  assert.deepEqual(["Product Engineer", "Engineer, Product Security"].map(titled("Product Engineer", ["product engineer*"])), [true, false]);
});
test("a job fits a map only when its postings carry the title, and the refusal says where to go", async (t) => {
  const atlas = open(t), me = (await startRoadmap(atlas, "ai", { name: "Robin" })).id;
  await assert.rejects(atlas.addJob("ai", me, { job: "Line cook" }), /does not fit the AI map\. None of its 120 postings.*It fits the Kitchen map \(120 postings\)/);
  await assert.rejects(atlas.addJob("ai", me, { job: "Astronaut" }), /No other map has it/);
  await assert.rejects(startRoadmap(atlas, "ai", { name: "New", jobs: ["ai-engineer", "Astronaut"] }), /does not fit/);
  assert.deepEqual([(await atlas.get().profile(me)).jobs, (await atlas.people.list()).map((p) => p.name)], [[], ["Robin"]]);
  assert.deepEqual(atlas.find("line cook").map((x) => [x.map, x.fits]), [["ai", false], ["kitchen", true]]);
});
test("one person goes to several jobs, each with its own numbers and its own route", async (t) => {
  const atlas = open(t), store = atlas.get(), me = (await startRoadmap(atlas, "ai", { name: "Robin", jobs: ["AI Engineer", "ai-engineer"] })).id;
  await followJob(atlas, "ai", me, { job: "Full-Stack Developer" });
  const p = await store.profile(me), [map, own] = store.roles(p);
  assert.deepEqual(p.jobs.map((j) => [j.id, j.name]), [["ai-engineer", undefined], ["my-full-stack-developer", "Full-Stack Developer"]]);
  assert.deepEqual([map.list.length, own.list.length, store.share(map, "evals") > 0.6, store.share(own, "evals"), store.share(own, "rag")], [120, 40, true, 0, 0.5]);
  assert.deepEqual(p.jobs.map((j) => j.route!.stops.map((s) => s.skill)), [["python", "rag", "evals"], ["python", "rag"]]);
  assert.ok(store.jobs().every((j) => j.id !== own.id), "the general map does not change");
  await assert.rejects(followJob(atlas, "ai", me, { job: "full stack developer" }), /already goes/);
  await assert.rejects(planRoute(null, store, me, { from: "job", hoursPerWeek: 5 }), /Say which job/);
  await planRoute(null, store, me, { from: "job", job: own.id, hoursPerWeek: 3, plan: { summary: "Mine.", stops: [{ skill: "evals", hours: 4, why: "To know." }] } });
  assert.deepEqual((await store.profile(me)).jobs.map((j) => [j.route!.hoursPerWeek, j.route!.stops.map((s) => s.skill)]), [[8, ["python", "rag", "evals"]], [3, ["python", "rag", "evals"]]]);
  await assert.rejects(planRoute(null, store, me, { from: "job", job: own.id, hoursPerWeek: 3, plan: { summary: "x", stops: [{ skill: "ghost", hours: 4, why: "?" }] } }), /not stations.*ghost/);
  await assert.rejects(atlas.editJob("ai", me, own.id, { job: "Astronaut" }), /does not fit/);
  await assert.rejects(atlas.editJob("ai", me, "ai-engineer", { job: "Full Stack Engineer" }), /follows the market/);
  assert.equal((await atlas.editJob("ai", me, own.id, { job: "Full Stack AI Engineer" })).id, "my-full-stack-ai-engineer");
  await store.removeJob(me, "ai-engineer");
  assert.deepEqual((await store.profile(me)).jobs.map((j) => j.id), ["my-full-stack-ai-engineer"]);
});
test("a roadmap written with a single job still opens", async (t) => {
  const atlas = open(t), store = atlas.get(), me = (await store.createProfile({ name: "Old" })).id, route = { role: "ai-engineer", from: "job", hoursPerWeek: 5, made: "2026-12-24", by: "demand", summary: "s", stops: [] };
  const { id, name, jobs, offersRoute, ...row } = await store.profile(me);
  await store.people!.db.query("update roadmaps set data = $2 where person = $1", [me, JSON.stringify({ ...row, job: "ai-engineer", route })]);
  assert.deepEqual((await store.profile(me)).jobs.map((j) => [j.id, j.route!.hoursPerWeek]), [["ai-engineer", 5]]);
  await store.setStatus(me, "rag", "known");
  assert.deepEqual([(await store.profile(me)).jobs.length, "job" in (await store.profile(me))], [1, false]);
  assert.deepEqual(upgraded({ ...row, id, name, job: "", route: { ...route, from: "offers" } } as never).offersRoute!.from, "offers");
});
test("a map can change and be deleted, but not under somebody who uses the job", async (t) => {
  const atlas = open(t), me = (await startRoadmap(atlas, "kitchen", { name: "Robin", jobs: ["chef"] })).id;
  await atlas.change("kitchen", { about: "All food.", jobs: [{ id: "baker", name: "Baker", titles: ["baker"] }], lines: [{ id: "bread", name: "Bread", about: "Dough." }] });
  assert.deepEqual([atlas.get("kitchen").info().about, atlas.get("kitchen").jobs().map((j) => j.id), atlas.get("kitchen").roadmap().lines.length], ["All food.", ["chef", "baker"], 3]);
  await assert.rejects(atlas.change("kitchen", { removeJobs: ["chef"] }), /Robin still goes to this job/);
  await assert.rejects(atlas.change("kitchen", { removeLines: ["base"] }), /no line called "base"/);
  await assert.rejects(atlas.change("ai", { name: "X" }), /fixed in the code/);
  await atlas.get("kitchen").removeJob(me, "chef"); await atlas.change("kitchen", { removeJobs: ["chef"], removeLines: ["bread"] });
  assert.throws(() => atlas.remove("kitchen", "kitchen"), /name does not match/); assert.throws(() => atlas.remove("ai", "AI"), /cannot be deleted/);
  atlas.remove("kitchen", "Kitchen");
  assert.deepEqual(atlas.ids(), ["ai"]);
});
test("a job somebody added has a private reading list, and many goals take turns", async (t) => {
  const atlas = open(t), store = atlas.get(), articles = new Articles(store.people!.db), me = (await startRoadmap(atlas, "ai", { name: "Robin", jobs: ["ai-engineer", "Full-Stack Developer"] })).id;
  assert.deepEqual((await targets(store)).map((x) => [x.goal, ownerOf(x.goal)]), [["job:ai-engineer", null], [ownJobGoal(me, "my-full-stack-developer"), me]]);
  await articles.add({ ...store, info: () => store.info(), skill: () => store.skill("rag"), experts: () => store.experts(), roadmap: () => store.roadmap(), open: async (u: string) => page(u, { published: new Date().toISOString().slice(0, 10), english: true }) } as never, ownJobGoal(me, "my-full-stack-developer"), { url: "https://ada.dev/p", about: "It shows how a team measured its answers.", why: "You can explain how to prove a change.", skills: ["rag"] });
  assert.deepEqual([(await articles.list("ai")).length, (await articles.list("ai", { goals: [ownJobGoal(me, "my-full-stack-developer")] })).length], [0, 1]);
  const projects = new Projects(atlas);
  for (let n = 0; n < 8; n++) { await projects.create(me, { name: `P${n}`, description: "Learn to cook at home." }); await projects.draw(me, `p${n}`, drawing()); }
  const ran: string[] = [], run: Run = async (x) => { ran.push(x.goal); };
  await findArticles([store], articles, { run, projects }); await findArticles([store], articles, { run, projects });
  assert.deepEqual([ran.length, new Set(ran).size], [MAX_TARGETS, MAX_TARGETS]);
  await store.people!.db.query("update searches set day = current_date - 1");
  await findArticles([store], articles, { run, projects });
  assert.equal(new Set(ran).size, 10, "the goals left out yesterday come first");
});
