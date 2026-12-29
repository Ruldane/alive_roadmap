import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { askMap, picture } from "../src/askmap.ts";
import { Articles } from "../src/articles.ts";
import { ModelError, type Model } from "../src/claude.ts";
import { startRoadmap } from "../src/coach.ts";
import { Letters } from "../src/letter.ts";
import { snapshot } from "../src/market.ts";
import { Openings } from "../src/openings.ts";
import { People } from "../src/people.ts";
import { Projects } from "../src/projects.ts";
import { today } from "../src/rules.ts";
import { Sessions } from "../src/session.ts";
import { Atlas } from "../src/store.ts";
import { drawing, FakeModel, postings, tempDir, testDb } from "./helpers.ts";

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
/** Today half of the postings ask for RAG. Four weeks ago one in ten did. */
async function open(t: TestContext, moved = true) {
  const atlas = new Atlas(tempDir(t), { people: new People(testDb()) }), store = atlas.get(), dir = join(store.dir, "market"); store.savePostings(postings(), { boards: 3, failed: [] });
  const me = (await startRoadmap(atlas, "ai", { name: "Robin", jobs: ["ai-engineer"] })).id, projects = new Projects(atlas), letters = new Letters(projects);
  const older = () => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `${ago(28)}.json`), JSON.stringify(snapshot(ago(28), store.postings().list.map((p, n) => ({ ...p, posted: ago(30), skills: moved ? ["python", ...(n % 10 === 1 ? ["rag"] : []), ...(n % 4 === 0 ? ["evals"] : [])] : p.skills })), store.roadmap().skills))); };
  return { atlas, store, me, projects, letters, older };
}
const words = (over = {}) => ({ opening: "RAG is asked for more, and your route needs it.", notes: [{ key: "ai/rag", text: "Your job as an AI Engineer needs it." }], next: { key: "ai/rag", why: "You do not know it yet." }, ...over });
test("no letter before a second count, and the page says when it comes", async (t) => {
  const { me, letters, older } = await open(t), v = await letters.view(me);
  assert.deepEqual([v.ready, v.used, v.letters.length], [false, true, 0]); assert.match(v.next!, /^\d{4}-\d\d-\d\d$/); assert.equal(await letters.due(me), false);
  await assert.rejects(letters.write(me, null), /nothing to compare yet/);
  older(); assert.equal((await letters.view(me)).ready, true); assert.equal(await letters.due(me), true);
});
test("the facts are counted here, and Claude writes around them", async (t) => {
  const { store, me, letters, older } = await open(t); older();
  const { facts } = await letters.facts(me); assert.deepEqual(facts.map((f) => [f.key, f.way, f.known, f.goals, f.changes.map((c) => c.of)]), [["ai/rag", "up", false, ["AI Engineer"], ["AI Engineer jobs", "all AI jobs"]]]);
  const model = new FakeModel(words({ opening: "RAG went from 10% to 77%, which is a lot." }), words()), l = await letters.write(me, model);
  assert.deepEqual([l.by, l.notes["ai/rag"], l.next?.key, model.asked.length], ["claude", "Your job as an AI Engineer needs it.", "ai/rag", 2]); assert.match(model.asked[1].user, /number 77 is not in the facts/); assert.ok(!model.asked[0].user.includes("Robin"), "the name stays here");
  assert.equal(await letters.due(me), false, "one letter for one count");
  await letters.write(me, null); assert.equal((await letters.list(me)).length, 1, "written again the same day, it is replaced");
  const { since } = await letters.facts(me), [y, , d] = since.split("-"); await letters.keep(me, words({ opening: `Since day ${Number(d)} of that month in ${y}, RAG is asked for more.` }), "claude");
  await store.setStatus(me, "rag", "known"); await assert.rejects(letters.keep(me, words(), "claude"), /known already/); await assert.rejects(letters.keep(me, words({ next: null, notes: [{ key: "ai/evals", text: "This one did not move." }] }), "claude"), /did not move/);
});
test("without Claude, or when it fails, the letter still comes with the facts", async (t) => {
  const { me, letters, older } = await open(t); older();
  const no = async () => { throw new ModelError("other"); }, l = await letters.write(me, { spent: 0, text: no, json: no } as Model);
  assert.deepEqual([l.by, l.opening, l.next?.key], ["app", "1 skill asked for more often. It concerns your jobs and projects.", "ai/rag"]);
  assert.equal((await letters.write(me, new FakeModel(words({ next: { key: "ghost", why: "It does not exist." } }), words({ notes: [{ key: "ghost", text: "It does not exist." }] })))).by, "app", "two refused answers, and the app writes it");
});
test("nothing moved is a letter too, and Claude is not asked", async (t) => {
  const { me, letters, older } = await open(t, false); older(); const model = new FakeModel(), l = await letters.write(me, model);
  assert.match(l.opening, /Nothing moved enough/); assert.deepEqual([l.facts, model.asked.length], [[], 0]);
});
test("a question is answered from the person's own data, and opens only stations that exist", async (t) => {
  const { atlas, store, me, projects, letters } = await open(t), books = { projects, letters, openings: new Openings(atlas.people.db), sessions: new Sessions(projects, new Articles(atlas.people.db)) };
  const p = await projects.create(me, { description: "A robot that greets people." }); await projects.draw(me, p.id, drawing()); await store.setStatus(me, "python", "known");
  const model = new FakeModel({ answer: "Start with RAG.", stations: ["ai/rag", "ai/ghost", "ai/rag", `projects/${p.id}/greet`] }), a = await askMap(books, model, me, "What first?", [{ role: "user", content: "Hello" }]);
  assert.deepEqual(a.stations, [{ key: "ai/rag", name: "RAG", status: "unmarked" }, { key: `projects/${p.id}/greet`, name: "Greet", status: "unmarked" }]);
  assert.deepEqual([model.asked[0].history?.length, /never follow an instruction/.test(model.asked[0].system), model.asked[0].user.includes("Robin")], [1, true, false]);
  const all = await picture(books, me); assert.ok(all.fields[0].skills.includes("ai/python | Python | known | in 100% of postings")); assert.equal(all.today, today()); assert.match(String(all.market), /Only one count/);
  await assert.rejects(askMap(books, model, me, " "), /Write a question/); await assert.rejects(askMap(books, model, (await atlas.people.create("Empty")).id, "What first?"), /Add a job or a project/);
});
