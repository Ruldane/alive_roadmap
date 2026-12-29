import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { monthsAgo, today } from "../src/rules.ts";
import { Roadmap } from "../src/schema.ts";
import { Atlas, Store } from "../src/store.ts";
import { lesson, page, posting, tempDir, tempStore } from "./helpers.ts";

const graphql = { name: "GraphQL APIs", line: "base", level: 2, terms: ["graphql"], prereqs: ["python"], lesson: lesson() };

test("a new skill is saved, placed at the end of its line and counted at once", (t) => {
  const store = tempStore(t);
  const s = store.addSkill(graphql);
  assert.equal(s.id, "graphql-apis");
  assert.deepEqual(store.roadmap().skills.map((x) => x.id), ["python", "graphql-apis", "rag", "evals"]);
  assert.equal(store.demand("graphql-apis")!.overall, 1);
  assert.equal(new Store(store.dir).skill("graphql-apis").name, "GraphQL APIs");
});
test("bad skills are refused and change nothing", (t) => {
  const store = tempStore(t), before = readFileSync(join(store.dir, "roadmap.json"), "utf8");
  const refuse = (over: object, why: RegExp) => assert.throws(() => store.addSkill({ ...graphql, ...over }), why);
  refuse({ line: "nowhere" }, /no line called/);
  refuse({ prereqs: ["ghost"] }, /ghost/);
  refuse({ name: "python" }, /already on the map/);
  refuse({ id: "Bad Id!" }, /lowercase/);
  refuse({ level: 7 }, /level/);
  refuse({ lesson: lesson({ learn: ["one"] }) }, /learn/);
  refuse({ lesson: lesson({ summary: "x".repeat(400) }) }, /summary/);
  assert.equal(readFileSync(join(store.dir, "roadmap.json"), "utf8"), before);
});
test("prerequisites cannot go in a circle", (t) => {
  assert.throws(() => tempStore(t).updateSkill("python", { prereqs: ["evals"] }), /circle/);
});
test("an update touches only what is given, keeps a backup, and recounts new terms", (t) => {
  const store = tempStore(t);
  store.updateSkill("rag", { lesson: { pitfall: "New pitfall." }, terms: ["graphql"] });
  const s = store.skill("rag");
  assert.deepEqual([s.lesson.pitfall, s.lesson.summary, s.name, s.updated], ["New pitfall.", "Say what a thing is.", "RAG", today()]);
  assert.equal(store.demand("rag")!.overall, 1);
  const [backup] = readdirSync(join(store.dir, "history"));
  assert.equal(JSON.parse(readFileSync(join(store.dir, "history", backup), "utf8")).skills[1].lesson.pitfall, "Doing it badly.");
});
test("a skill others need cannot be deleted", (t) => {
  const store = tempStore(t);
  assert.throws(() => store.deleteSkill("rag"), /evals/);
  store.deleteSkill("evals"); store.deleteSkill("rag");
  assert.equal(store.roadmap().skills.length, 1);
});
test("facts of a resource come from the page, not from the caller", async (t) => {
  const store = tempStore(t, (u) => page(u, { title: "Real title", author: "Ada L" }));
  const r = await store.addResource("rag", { url: "https://ada.dev/rag", type: "article", note: "Good.", title: "Fake", published: "2099-01-01" });
  assert.deepEqual([r.title, r.author, r.expert, r.published, r.checked.how], ["Real title", "Ada L", "ada", monthsAgo(3), "automatic"]);
  await assert.rejects(store.addResource("rag", { url: "https://ada.dev/rag", type: "article", note: "Again." }), /already there/);
  await assert.rejects(store.addResource("rag", { url: "https://random.blog/x", type: "article", note: "No." }), /does not belong/);
});
test("what was seen in a browser is ignored when the page answers, and follows the same rules when it does not", async (t) => {
  let status = 200;
  const store = tempStore(t, (u) => page(u, { status, title: "Real", problem: status === 200 ? undefined : "Refused." }));
  const seen = { title: "Claimed", author: "Ada" };
  assert.equal((await store.check({ url: "https://ada.dev/a", type: "article", note: "n" }, { ...seen, published: today() })).title, "Real");
  status = 429;
  const video = { url: "https://www.youtube.com/watch?v=abc", type: "video", note: "n" };
  await assert.rejects(store.check(video), /Refused/);
  await assert.rejects(store.check(video, { ...seen, published: today(), views: 50_000 }), /channel/);
  await assert.rejects(store.check(video, { ...seen, published: today(), views: 50_000, channel: "someone" }), /not on the list/);
  await assert.rejects(store.check(video, { ...seen, published: today(), views: 500, channel: "AdaTeaches" }), /500 views/);
  await assert.rejects(store.check(video, { ...seen, views: 50_000, channel: "AdaTeaches" }), /No date/);
  const ok = await store.check(video, { ...seen, published: today(), views: 50_000, minutes: 12, channel: "AdaTeaches" });
  assert.deepEqual([ok.expert, ok.views, ok.minutes, ok.checked.how], ["ada", 50_000, 12, "browser"]);
});
test("Udemy courses need a listed teacher, 10,000 reviews and an update within a year", async (t) => {
  const store = tempStore(t, (u) => page(u, { status: 403, problem: "Refused." }));
  const url = "https://www.udemy.com/course/x/", input = { url, type: "course", note: "n" }, good = { title: "X", author: "Ada L.", expert: "ada", reviews: 20_000, updated: monthsAgo(2), rating: 4.7 };
  assert.equal((await store.check(input, good)).reviews, 20_000);
  assert.equal((await store.check(input, { ...good, updated: monthsAgo(2).slice(0, 7) })).updated, monthsAgo(2).slice(0, 8) + "01");
  await assert.rejects(store.check(input, { ...good, reviews: 9_000 }), /10000 reviews/);
  await assert.rejects(store.check(input, { ...good, updated: monthsAgo(13) }), /12 months/);
  await assert.rejects(store.check(input, { ...good, updated: undefined, published: today() }), /12 months/);
  await assert.rejects(store.check(input, { ...good, expert: "bob" }), /Udemy name/);
});
test("a recheck marks dead links, and says nothing when the connection is down", async (t) => {
  let answer = {};
  const store = tempStore(t, (u) => page(u, answer));
  await store.addResource("rag", { url: "https://ada.dev/rag", type: "article", note: "n" });
  answer = { status: 0, problem: "No connection." };
  assert.deepEqual(await store.recheck(), { checked: 0, unreachable: 1, broken: [] });
  assert.ok(store.skill("rag").resources[0].checked.ok);
  answer = { status: 404, problem: "The page answers with error 404." };
  assert.equal((await store.recheck()).broken.length, 1);
  assert.equal(store.skill("rag").resources[0].checked.ok, false);
  answer = {};
  await store.recheck();
  assert.ok(store.skill("rag").resources[0].checked.ok);
});
test("a refresh that brings back too little keeps the old numbers", (t) => {
  const store = tempStore(t);
  assert.throws(() => store.savePostings([posting(1, "python")], { boards: 1, failed: [] }), /Too few/);
  assert.equal(store.postings().list.length, 120);
});
test("a route skips known skills and puts what is needed first", async (t) => {
  const store = tempStore(t);
  assert.deepEqual(store.route("ai-engineer").map((s) => s.skill.id), ["python", "rag", "evals"]);
  const me = (await store.createProfile({ name: "Me" })).id;
  await store.setStatus(me, "python", "known");
  assert.deepEqual(store.route("ai-engineer", await store.profile(me)).map((s) => s.skill.id), ["rag", "evals"]);
  assert.throws(() => store.route("astronaut"), /no job/);
  await assert.rejects(async () => store.setStatus(me, "ghost", "known"), /no skill/);
  await assert.rejects(async () => store.setStatus(me, "rag", "maybe"));
});
test("a damaged file is reported, not overwritten", (t) => {
  const store = tempStore(t);
  writeFileSync(join(store.dir, "roadmap.json"), "{ half");
  assert.throws(() => store.addSkill(graphql), /not valid JSON/);
  assert.equal(readFileSync(join(store.dir, "roadmap.json"), "utf8"), "{ half");
});
test("several processes writing at once lose nothing", async (t) => {
  const dir = tempDir(t), url = new URL("../src/store.ts", import.meta.url).href;
  const code = (n: number) => `const { Store } = await import(${JSON.stringify(url)}); const s = new Store(${JSON.stringify(dir)}); for (let i = 0; i < 8; i++) s.addSkill({ name: "S${n} " + i, line: "base", level: 1, terms: ["x"], prereqs: [], lesson: ${JSON.stringify(lesson())} });`;
  const codes = await Promise.all([1, 2, 3, 4].map((n) => new Promise((r) => spawn(process.execPath, ["--input-type=module", "-e", code(n)], { stdio: "inherit" }).on("close", r))));
  assert.deepEqual(codes, [0, 0, 0, 0]);
  assert.equal(new Store(dir).roadmap().skills.length, 3 + 32);
  assert.ok(!existsSync(join(dir, "write.lock")));
});
const real = new Atlas(new URL("../data", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"));
for (const store of real.all()) test(`the real data follows every rule: ${store.info().name}`, () => {
  const r = Roadmap.parse(store.roadmap()), experts = new Set(store.experts().map((e) => e.id));
  for (const s of r.skills) {
    assert.ok(s.resources.length >= 2, `${s.id} has ${s.resources.length} resources`);
    for (const x of s.resources) assert.ok(experts.has(x.expert), `${s.id}: ${x.expert}`);
    assert.ok(store.demand(s.id)!.companies > 0, `${s.id} is asked for by nobody`);
  }
  assert.deepEqual(store.uncovered().map((s) => `${s.id}: ${s.points.map((p) => p.text).join("; ")}`), [], "every point needs a source that teaches it");
});
test("a new map starts empty, takes a station over with its experts, and refuses a double", (t) => {
  const dir = tempDir(t), atlas = new Atlas(dir), map = { id: "cooking", name: "Cooking", about: "Kitchens.", jobs: [{ id: "cook", name: "Cook", also: "", titles: ["cook*"] }], lines: [{ id: "base", name: "Base", about: "First." }, { id: "sauce", name: "Sauces", about: "Then." }] };
  atlas.get().attach("python", { url: "https://ada.dev/py", type: "docs", note: "Good.", title: "Py", expert: "ada", published: "2026-05-01", covers: [{ point: 0, where: "x" }], checked: { on: "2026-05-02", how: "automatic", dateFrom: "page", ok: true } });
  assert.equal(atlas.create(map).roadmap().skills.length, 0);
  assert.throws(() => atlas.create(map), /already a map/);
  const s = atlas.copySkill("ai", "python", "cooking", "sauce");
  assert.deepEqual([s.line, s.resources[0].covers!.length, atlas.get("cooking").experts().map((e) => e.id), atlas.ids()], ["sauce", 1, ["ada"], ["ai", "cooking"]]);
});
