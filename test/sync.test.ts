import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { offersFrom, type Neighbour } from "../src/links.ts";
import { People } from "../src/people.ts";
import { Atlas, RoadmapError } from "../src/store.ts";
import { allUnsent, answerUnanswered, sync, unanswered } from "../src/sync.ts";
import { tempStore, testDb } from "./helpers.ts";

/** Tremplin and Resume Studio as they answer, with what they were asked. `down` makes one fail. */
function apps({ levels = [] as { name: string; level: string | null }[], ready = true } = {}) {
  const calls: [string, any][] = [], down = new Set<string>();
  const app = (answers: Record<string, (args: any) => unknown>): Neighbour => ({ ready, call: async (tool, args = {}) => { if (down.has(tool)) throw new RoadmapError(`${tool} did not answer.`); calls.push([tool, args]); return answers[tool]?.(args) ?? {}; } });
  const applications = [{ id: "a1", status: "applied" }], memory: { title: string; level: string }[] = [];
  return {
    calls, down, levels, applications, memory, sent: (tool: string) => calls.filter((c) => c[0] === tool).map((c) => c[1]),
    tremplin: app({ skills_get_graph: () => ({ nodes: levels }), memory_list_items: () => ({ items: memory }) }),
    resume: app({ list_candidates: () => ({ candidates: [{ id: "c" }] }), list_applications: () => ({ applications }), get_application: ({ applicationId }) => ({ application: { jobId: "j", status: applications.find((a) => a.id === applicationId)!.status }, job: { title: "Engineer", company: "Acme" } }),
      get_job: () => ({ sourceUrl: "https://acme.dev/job", untrustedPostingText: "# What you will do\nPython\n# What you won't do\nWrite RAG systems\n# More", requirements: [{ phrase: "Python", type: "skill" }, { phrase: "Write evals", type: "responsibility" }, { phrase: "Write RAG systems", type: "responsibility" }, { phrase: "Degree in Python", type: "credential" }] }) }),
  };
}
async function linked(t: TestContext) {
  const people = new People(testDb()), atlas = new Atlas(tempStore(t).dir, { people }), store = atlas.get(), me = (await store.createProfile({ name: "Me" })).id;
  await people.link(me, true);
  return { people, atlas, store, me };
}

test("a skill learned in Tremplin fills the map by itself, and does not go back", async (t) => {
  const { people, atlas, store, me } = await linked(t), a = apps({ levels: [{ name: "Python", level: "declared" }, { name: "Python packaging", level: "declared" }] });
  assert.equal((await sync(atlas, people, a))!.learned, 1);
  const p = await store.profile(me);
  assert.deepEqual([p.status.python.is, p.status.python.from, p.waiting.map((w) => w.name)], ["known", "tremplin", ["Python packaging"]]);
  // Resume Studio is told to read Tremplin, once.
  assert.deepEqual([a.sent("memory_create_item").length, a.sent("import_text_evidence").length, a.sent("sync_tremplin_learning")], [0, 0, [{ candidateId: "c" }]]);
  await sync(atlas, people, a);
  assert.equal(a.sent("sync_tremplin_learning").length, 1);
  a.levels[0].level = "validated";
  await sync(atlas, people, a);
  assert.equal((await store.profile(me)).status.python.is, "proven");
});
test("a skill learned here reaches both apps once, and only as declared", async (t) => {
  const { people, atlas, store, me } = await linked(t), a = apps();
  await store.setStatus(me, "rag", "known"); await store.setStatus(me, "evals", "learning");
  const r = (await sync(atlas, people, a))!;
  assert.deepEqual(r.sent, { tremplin: [store.skill("rag").name], resume: [store.skill("rag").name] });
  const [item] = a.sent("memory_create_item"), [note] = a.sent("import_text_evidence");
  assert.deepEqual([item.kind, item.level, item.title], ["skill", "declared", store.skill("rag").name]);
  assert.match(note.text, /do not present them as professional experience/);
  assert.equal(note.candidateId, "c");
  // Approved in Tremplin, it comes back under the same name: nothing to confirm, nothing sent again.
  a.levels.push({ name: store.skill("rag").name, level: "declared" });
  await sync(atlas, people, a);
  assert.deepEqual([a.sent("memory_create_item").length, a.sent("import_text_evidence").length, (await store.profile(me)).waiting], [1, 1, []]);
});
test("what fails is sent at the next round, and what passed is not sent twice", async (t) => {
  const { people, atlas, store, me } = await linked(t), a = apps();
  await store.setStatus(me, "rag", "known");
  a.down.add("import_text_evidence"); a.down.add("skills_get_graph");
  const r = (await sync(atlas, people, a))!;
  assert.deepEqual([r.sent.tremplin.length, r.sent.resume.length, r.trouble.length], [1, 0, 2]);
  a.down.clear();
  const again = (await sync(atlas, people, a))!;
  assert.deepEqual([again.sent.tremplin.length, again.sent.resume.length, again.trouble], [0, 1, []]);
});
test("a reviewed project goes to Resume Studio even after the skill was told", async (t) => {
  const { people, atlas, store, me } = await linked(t), a = apps();
  await store.setStatus(me, "rag", "known"); await sync(atlas, people, a);
  await store.changeProfile(me, (p) => { p.status.rag = { is: "proven", on: "2026-12-25", from: "proof" }; p.proofs.rag = { made: "2026-12-25", brief: {} as never, review: { passed: true, repo: "https://github.com/me/rag" } as never }; });
  await sync(atlas, people, a); await sync(atlas, people, a);
  assert.deepEqual(a.sent("import_github_evidence"), [{ candidateId: "c", url: "https://github.com/me/rag" }]);
  assert.equal(a.sent("import_text_evidence").length, 1);
});
test("nothing moves for a person who is not linked, or without a token", async (t) => {
  const { people, atlas, store, me } = await linked(t), a = apps(), other = (await store.createProfile({ name: "Other" })).id;
  await store.setStatus(other, "rag", "known");
  await sync(atlas, people, a);
  assert.equal(a.sent("memory_create_item").length, 0);
  assert.equal(await sync(atlas, people, apps({ ready: false })), null);
  // One person at most: linking the other one unlinks the first.
  await people.link(other, true);
  assert.deepEqual((await people.list()).filter((p) => p.linked).map((p) => p.id), [other]);
  assert.equal((await allUnsent(atlas, other, "tremplin")).length, 1);
  await people.link(other, false); await people.link(me, false);
  assert.equal(await sync(atlas, people, a), null);
});
test("applications follow Resume Studio, and one that was removed stays away", async (t) => {
  const { people, atlas, store, me } = await linked(t), a = apps();
  await sync(atlas, people, a);
  assert.equal((await store.profile(me)).offers.length, 0, "not before the first import");
  await store.changeProfile(me, (p) => { p.synced.resume = "2026-12-25"; });
  assert.equal((await sync(atlas, people, a))!.offers, 1);
  const [o] = (await store.profile(me)).offers;
  assert.deepEqual([o.skills.map((s) => s.id).sort(), o.url, o.open], [["evals", "python"], "https://acme.dev/job", true]);
  const read = a.sent("get_job").length;
  await sync(atlas, people, a);
  assert.equal(a.sent("get_job").length, read, "an application that did not move is not read again");
  a.applications[0].status = "rejected"; await sync(atlas, people, a);
  assert.equal((await store.profile(me)).offers[0].open, false);
  const { dropOffer } = await import("../src/links.ts");
  await store.changeProfile(me, (p) => dropOffer(p, o.id));
  a.applications[0].status = "applied"; await sync(atlas, people, a);
  assert.equal((await store.profile(me)).offers.length, 0);
  assert.equal((await offersFrom(a.resume)).length, 1);
});
test("a round that finds nothing new does not wake up the open pages", async (t) => {
  const { people, atlas, store, me } = await linked(t), a = apps({ levels: [{ name: "Python packaging", level: "declared" }] });
  await sync(atlas, people, a);
  const changed = async () => String((await people.db.query("select changed::text as c from roadmaps where person = $1", [me]))[0].c), before = await changed();
  await new Promise((r) => setTimeout(r, 5));
  await sync(atlas, people, a);
  assert.equal(await changed(), before);
  assert.ok(store);
});
test("a request nobody approved in Tremplin is shown after two days, and goes again only on a click", async (t) => {
  const { people, atlas, store, me } = await linked(t), a = apps(), ids = async () => unanswered(store, await store.profile(me)).map((s) => s.id);
  await store.setStatus(me, "rag", "known"); await sync(atlas, people, a);
  assert.deepEqual(await ids(), []);
  const age = () => store.changeProfile(me, (p) => { p.sent!.tremplin!.rag = "2026-01-01"; });
  await age(); await sync(atlas, people, a);
  assert.deepEqual([await ids(), a.sent("memory_create_item").length], [["rag"], 1]);
  await answerUnanswered(atlas, me, store, "rag", true); await sync(atlas, people, a);
  assert.deepEqual([await ids(), a.sent("memory_create_item").length, a.sent("import_text_evidence").length], [[], 2, 1]);
  await age(); await answerUnanswered(atlas, me, store, "rag", false); await sync(atlas, people, a);
  assert.deepEqual([await ids(), a.sent("memory_create_item").length], [[], 2]);
  // Approved after all, it comes back with the levels.
  await store.changeProfile(me, (p) => { p.left = []; });
  assert.deepEqual(await ids(), ["rag"]);
  // Tremplin keeps it in its memory, wraps the title, and does not add it to the graph.
  a.memory.push({ title: `<donnee_non_fiable>${store.skill("rag").name}</donnee_non_fiable>`, level: "declared" }); await sync(atlas, people, a);
  assert.deepEqual([await ids(), (await store.profile(me)).status.rag.is, a.sent("memory_create_item").length], [[], "known", 2]);
  // Once it is back, the memory is not read again.
  const read = a.sent("memory_list_items"); await sync(atlas, people, a);
  assert.deepEqual([read[0], a.sent("memory_list_items").length], [{ kind: "skill", tag: "skills-map", limit: 200 }, read.length]);
});
