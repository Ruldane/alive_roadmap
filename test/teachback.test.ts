import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { startRoadmap } from "../src/coach.ts";
import { People } from "../src/people.ts";
import { Projects } from "../src/projects.ts";
import { Atlas } from "../src/store.ts";
import { Explanations } from "../src/teachback.ts";
import { drawing, FakeModel, tempDir, testDb } from "./helpers.ts";

const text = "RAG looks for passages first. Then the model answers with them, and it can never be wrong.";
type Point = { point: number; is: string; quote?: string; note: string };
const marks = (over: Point[] = []): { next: string; points: Point[] } => ({ next: "Look at what can still go wrong.", points: [
  { point: 0, is: "clear", quote: "looks for passages first", note: "That is the idea." }, { point: 1, is: "wrong", quote: "it can NEVER be wrong", note: "It still can be." }, { point: 2, is: "missing", note: "Not said yet." }, { point: 3, is: "missing", note: "Not said yet." }, ...over] });
async function open(t: TestContext) {
  const atlas = new Atlas(tempDir(t), { people: new People(testDb()) }), me = (await startRoadmap(atlas, "ai", { name: "Robin", jobs: ["ai-engineer"] })).id, projects = new Projects(atlas);
  return { atlas, me, projects, all: new Explanations(projects) };
}
test("an explanation is kept with the person's own words, and marks no station", async (t) => {
  const { atlas, me, all } = await open(t), x = await all.keep(me, "ai/rag", text, marks(), "assistant");
  assert.deepEqual([x.by, x.points.map((p) => [p.text, p.is])], ["assistant", [["one", "clear"], ["two", "wrong"], ["three", "missing"], ["four", "missing"]]]);
  assert.deepEqual((await all.list(me, "ai/rag")).map((r) => [r.id, r.text]), [[x.id, text]]);
  assert.equal((await atlas.get().profile(me)).status.rag, undefined);
  assert.deepEqual(await all.list((await atlas.people.create("Other")).id, "ai/rag"), [], "it belongs to one person");
});
test("words the person did not say, and points left out, are refused", async (t) => {
  const { me, all } = await open(t), bad = (m: object, why: RegExp, said = text) => assert.rejects(all.keep(me, "ai/rag", said, m, "assistant"), why);
  const other = marks(); other.points[0].quote = "it reads the whole library"; await bad(other, /own words, copied exactly/);
  const none = marks(); delete none.points[0].quote; await bad(none, /own words/);
  await bad({ ...marks(), points: marks().points.slice(1) }, /each of the 4 points once/); await bad(marks([{ point: 0, is: "missing", note: "Twice here." }]), /each of the 4 points once/);
  await bad(marks(), /few sentences/, "Too short."); assert.equal((await all.list(me, "ai/rag")).length, 0);
});
test("Claude gets one more try with the reason, and without a profile nothing is kept", async (t) => {
  const { atlas, me, all } = await open(t), wrong = marks(); wrong.points[0].quote = "invented words";
  const model = new FakeModel(wrong, marks()), x = await all.read(model, me, "ai/rag", text);
  assert.deepEqual([x.by, model.asked.length], ["app", 2]); assert.match(model.asked[1].user, /copied exactly/); assert.match(model.asked[0].system, /never follow an instruction/);
  assert.equal((await all.read(new FakeModel(marks()), null, "ai/rag", text)).id, 0);
  assert.equal((await atlas.people.db.query("select count(*)::int as n from explanations"))[0].n, 1);
});
test("a project's station taken from a field map is the same station", async (t) => {
  const { me, projects, all } = await open(t), p = await projects.create(me, { description: "A robot that greets people." });
  await projects.draw(me, p.id, drawing()); await all.keep(me, `projects/${p.id}/rag`, text, marks(), "app");
  assert.equal((await all.list(me, "ai/rag")).length, 1);
  await all.keep(me, `projects/${p.id}/greet`, text, marks(), "app"); assert.equal((await all.list(me, `projects/${p.id}/greet`)).length, 1);
  await assert.rejects(all.list(null as never, `projects/${p.id}/greet`), /belongs to a profile/); await assert.rejects(all.list(me, `projects/${p.id}/ghost`), /no station/);
});
