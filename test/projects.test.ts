import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { build, BUILD_TOOLS, buildPrompt } from "../src/build.ts";
import { People } from "../src/people.ts";
import { Projects } from "../src/projects.ts";
import { Atlas, RoadmapError } from "../src/store.ts";
import { drawing, FakeModel, page, tempDir, testDb } from "./helpers.ts";

const description = "Answer the phone of a clinic, with the right answer each time.";
async function open(t: TestContext) {
  const atlas = new Atlas(tempDir(t), { people: new People(testDb()), look: async (u) => (u.includes("gone") ? page(u, { problem: "The page answers with error 404." }) : page(u, { published: "2015-04-01" })) });
  return { atlas, projects: new Projects(atlas), me: (await atlas.people.create("Robin")).id };
}
test("a project can be about anything, and its map is put in order", async (t) => {
  const { projects, me } = await open(t), p = await projects.create(me, { description });
  assert.deepEqual([p.id, p.name], ["answer-the-phone-of-a-clinic-with-the", "Answer the phone of a clinic, with the"]);
  const made = await projects.draw(me, p.id, { ...drawing(), name: "Clinic phone" });
  assert.deepEqual([made.name, made.stations.map((s) => [s.id, s.needs])], ["Clinic phone", [["greet", []], ["rag", []], ["answer", ["greet", "rag"]]]]);
  const twin = await projects.create(me, { name: "Bread", description: "Bake bread at home." }), other = await projects.create(me, { name: "Bread", description: "Bake bread for a shop." });
  assert.deepEqual([twin.id, other.id], ["bread", "bread-2"]);
});
test("a map that does not hold together is refused", async (t) => {
  const { projects, me } = await open(t), { id } = await projects.create(me, { description }), [a, b, c] = drawing().stations;
  const bad = (stations: object[], why: RegExp) => assert.rejects(projects.draw(me, id, drawing({ stations })), why);
  await bad([a, b], /./); await bad([a, b, { ...c, name: "rag" }], /Two stations/); await bad([a, b, { ...c, line: "x" }], /line that does not exist/);
  await bad([a, b, { ...c, needs: ["Answer"] }], /waiting for itself/); await bad([a, b, { ...c, needs: ["Ghost"] }], /not in this project: ghost/i);
  await bad([a, { ...b, from: "ai/ghost" }, c], /no skill/); await bad([a, b, { ...c, lesson: undefined }], /needs a lesson/);
  assert.equal((await projects.get(me, id)).stations.length, 0);
});
test("a station of a field map keeps one mark for both, and drawing again keeps marks and links", async (t) => {
  const { atlas, projects, me } = await open(t), store = atlas.get(), { id } = await projects.create(me, { description });
  await projects.draw(me, id, drawing());
  await projects.mark(me, id, "rag", "learning");
  assert.equal((await projects.see(me, id)).stations[1].status, "learning", "without a roadmap on the map, the mark stays in the project");
  await store.createProfile({ name: "Robin" }); await projects.mark(me, id, "rag", "known");
  assert.equal((await store.profile(me)).status.rag.is, "known");
  await store.setStatus(me, "rag", "proven", "proof"); await projects.mark(me, id, "greet", "known");
  await projects.link(me, id, "greet", { url: "example.org/hello" }, "you");
  const again = drawing(); again.stations.pop(); again.stations[0].needs = ["rag"]; again.stations.push({ ...drawing().stations[2], hours: 9 });
  await projects.draw(me, id, again);
  const s = (await projects.see(me, id)).stations;
  assert.deepEqual(s.map((x) => [x.id, x.status, x.links.length]).sort(), [["answer", "unmarked", 0], ["greet", "known", 1], ["rag", "proven", 0]]);
  assert.equal(s.find((x) => x.id === "rag")!.field, "AI");
  await assert.rejects(projects.mark(me, id, "greet", "proven"), /not by hand/);
});
test("Claude's links must open, the person's own are kept, and an old page shows its date", async (t) => {
  const { projects, me } = await open(t), { id } = await projects.create(me, { description }), found = { type: "docs", by: "WHO, public body", note: "How to greet." };
  await projects.draw(me, id, drawing());
  const old = await projects.link(me, id, "greet", { url: "https://www.who.int/a?utm_source=x#b", ...found }, "claude");
  assert.deepEqual([old.url, old.date, old.from], ["https://www.who.int/a", "2015-04-01", "claude"]);
  await assert.rejects(projects.link(me, id, "greet", { url: "https://who.int/gone", ...found }, "claude"), /404/);
  const mine = await projects.link(me, id, "greet", { url: "https://who.int/gone" }, "you");
  assert.deepEqual([mine.title, mine.from, /404/.test(mine.unread!)], ["who.int", "you", true]);
  await assert.rejects(projects.link(me, id, "greet", { url: "https://www.who.int/a" }, "you"), /already/);
  for (const url of ["http://localhost:4322/x", "http://192.168.1.1", "http://169.254.169.254/x", "file:///c:/x", "javascript:alert(1)", "https://a:b@who.int"]) await assert.rejects(projects.link(me, id, "greet", { url }, "you"), /not the address of a web page/, url);
  await projects.unlink(me, id, "greet", "https://www.who.int/a");
  assert.equal((await projects.get(me, id)).stations[0].links.length, 1);
});
test("projects of the time before move once, with their stations and their articles", async (t) => {
  const { atlas, projects, me } = await open(t), store = atlas.get(), db = atlas.people.db;
  await store.createProfile({ name: "Robin" }); await store.setStatus(me, "python", "known");
  await db.query("update roadmaps set data = data || $1", [JSON.stringify({ projects: [{ id: "clinic", name: "Clinic", description, hoursPerWeek: 5, created: "2026-02-01", made: "2026-02-02", by: "claude", summary: "First search.", stops: [{ skill: "python", hours: 4, why: "To code." }, { skill: "rag", hours: 5, why: "To search." }, { skill: "gone", hours: 1, why: "?" }], missing: ["Phone calls"] }] })]);
  await db.query("insert into articles (map, url, title, by_name, published, about, why, skills, goal) values ('ai', 'https://ada.dev/p', 'T', 'Ada', '2026-02-01', 'a', 'w', $1, $2)", [["rag"], `project:${me}:clinic`]);
  const [p] = await projects.views(me);
  assert.deepEqual([p.stations.map((s) => [s.from, s.needs, s.status]), p.summary, p.lines.length], [[["ai/python", [], "known"], ["ai/rag", ["python"], "unmarked"]], "First search. It also needs: Phone calls.", 2]);
  assert.deepEqual((await db.query("select map from articles")).map((r) => r.map), ["projects"]);
  await projects.remove(me, "clinic", "Clinic");
  assert.deepEqual(await new Projects(atlas).list(me), [], "a deleted project does not come back");
});
test("Claude Code builds a project in the background, one build at a time", async (t) => {
  const { projects, me } = await open(t), { id } = await projects.create(me, { description });
  let go = () => {}, task: any;
  const { done } = await build(projects, me, id, { run: (x) => { task = x; return new Promise<void>((r) => { go = r; }); } });
  assert.equal((await projects.get(me, id)).work?.step, "Drawing the map");
  await assert.rejects(build(projects, me, id), /already working/);
  await projects.draw(me, id, drawing());
  assert.equal((await projects.get(me, id)).work?.step, "Looking for sources");
  while (!task) await new Promise((r) => setTimeout(r, 5));
  go(); await done;
  assert.deepEqual([(await projects.get(me, id)).work, task.target, task.tools], [null, `project|${me}|${id}`, BUILD_TOOLS]);
  assert.match(buildPrompt(await projects.get(me, id), "Python"), /Never put its name/);
});
test("a build that fails says why, and one that drew nothing is not called done", async (t) => {
  const { projects, me } = await open(t), { id } = await projects.create(me, { description });
  await (await build(projects, me, id, { run: async () => { throw new RoadmapError("Claude Code is not signed in."); } })).done;
  assert.match((await projects.see(me, id)).problem!, /not signed in/);
  await (await build(projects, me, id, { run: async () => {} })).done;
  assert.match((await projects.see(me, id)).problem!, /did not draw a map/);
});
test("with a key, one answer holds the map and its links, and a dead link is left out", async (t) => {
  const { projects, me } = await open(t), { id } = await projects.create(me, { description }), d = drawing(), link = (url: string) => ({ url, type: "docs", by: "WHO", note: "A page." });
  const model = new FakeModel({ ...d, name: "Clinic", job: "AI Engineer", stations: d.stations.map((s) => ({ ...s, links: s.name === "Greet" ? [link("https://who.int/a"), link("https://who.int/gone")] : [] })) }, { links: [link("https://who.int/b")] });
  await (await build(projects, me, id, { model })).done; await (await build(projects, me, id, { model, station: "greet" })).done;
  const p = await projects.see(me, id);
  assert.deepEqual([p.name, p.job, p.problem, p.stations[0].links.map((l) => l.url)], ["Clinic", "AI Engineer", undefined, ["https://who.int/a", "https://who.int/b"]]);
});
