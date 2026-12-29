import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Articles, tidy } from "../src/articles.ts";
import { claudePath } from "../src/claudecode.ts";
import { findArticles, jobGoal, projectGoal, projectPrompt, projectTargets, prompt, targets, type Run } from "../src/daily.ts";
import { Projects } from "../src/projects.ts";
import { monthsAgo, today } from "../src/rules.ts";
import { readHtml, type Evidence } from "../src/verify.ts";
import { Atlas } from "../src/store.ts";
import { drawing, page, tempStore } from "./helpers.ts";

const description = "A phone assistant for a clinic. It answers with RAG over the clinic's documents, and we want to know when it is wrong.";
const good = { about: "It shows how a team measured answers with a fixed set of questions.", why: "You can explain how to prove that a change helped.", skills: ["evals"] };
const open = (t: TestContext, over: (url: string) => Partial<Evidence> = () => ({})) => { const store = tempStore(t, (u) => page(u, { published: today(), english: true, words: 1150, author: "Ada", ...over(u) })); return { store, articles: new Articles(store.people!.db), projects: new Projects(new Atlas(store.dir, { people: store.people, look: async (u) => page(u, { published: monthsAgo(3), english: true, words: 1150, ...over(u) }) })) }; };

test("an article takes its title, author and date from the page", async (t) => {
  const { store, articles } = open(t), a = await articles.add(store, "map", { url: "https://ada.dev/post/?utm_source=x#part", ...good });
  assert.deepEqual([a.url, a.title, a.by, a.published, a.minutes], ["https://ada.dev/post", "A page", "Ada", today(), 5]);
  await assert.rejects(articles.add(store, "map", { url: "https://ada.dev/post", ...good }), /suggested before/);
  assert.equal(tidy("https://a.dev/x?id=2&utm_medium=y"), "https://a.dev/x?id=2");
});
test("old, foreign, unknown or undated pages are refused, and a day holds four", async (t) => {
  const { store, articles } = open(t, (u) => (u.includes("old") ? { published: monthsAgo(2), updated: today() } : u.includes("french") ? { english: false } : u.includes("undated") ? { published: undefined } : u.includes("gone") ? { problem: "The page answers with error 404." } : {}));
  const add = (path: string, over = {}) => articles.add(store, "map", { url: `https://ada.dev/${path}`, ...good, ...over });
  await assert.rejects(add("old"), /Too old/); await assert.rejects(add("french"), /not in English/); await assert.rejects(add("undated"), /No publication date/); await assert.rejects(add("gone"), /404/);
  await assert.rejects(add("x", { url: "https://random.blog/x" }), /recognised experts/); await assert.rejects(add("x", { skills: ["ghost"] }), /no skill/);
  for (const n of [1, 2, 3, 4]) await add(`p${n}`);
  await assert.rejects(add("p5"), /list is full/);
  assert.equal((await articles.add(store, jobGoal("ai-engineer"), { url: "https://ada.dev/p5", ...good })).goal, "job:ai-engineer");
});
test("the text of a page says its language and its length", () => {
  const body = (s: string) => readHtml(`<html lang="fr"><article><p>${s.repeat(20)}</p></article></html>`);
  assert.deepEqual([body("The model reads the text and it is good for the team. ").english, body("Le modèle lit le texte et il est bon pour toute une équipe. ").english], [true, false]);
  assert.equal(body("The model reads the text and it is good for the team. ").words, 240);
});
test("read is one person's mark, and counts for the same page on another list", async (t) => {
  const { store, articles } = open(t), a = (await store.createProfile({ name: "A" })).id, b = (await store.createProfile({ name: "B" })).id, url = "https://ada.dev/p";
  const one = await articles.add(store, "map", { url, ...good }); await articles.add(store, "job:ai-engineer", { url, ...good });
  await articles.mark(a, one.id, true);
  const read = async (person: string) => (await articles.list("ai", { person })).map((x) => !!x.read);
  assert.deepEqual([await read(a), await read(b)], [[true, true], [false, false]]);
  await articles.mark(a, one.id, false);
  assert.deepEqual(await read(a), [false, false]);
  await assert.rejects(articles.mark(a, 999, true), /no longer/);
});

test("each job and each project gets its own search, once a day", async (t) => {
  const { store, articles, projects } = open(t);
  assert.deepEqual((await targets(store)).map((x) => x.goal), ["map"]);
  const a = (await store.createProfile({ name: "A", jobs: ["ai-engineer"] })).id; await store.createProfile({ name: "B", jobs: ["ai-engineer"] });
  await projects.create(a, { name: "Clinic phone", description });
  assert.deepEqual(await projectTargets(projects), [], "nothing to read about before the map is drawn");
  await projects.draw(a, "clinic-phone", drawing());
  assert.deepEqual([...await targets(store), ...await projectTargets(projects)].map((x) => x.goal), [jobGoal("ai-engineer"), projectGoal(a, "clinic-phone")]);
  const ran: string[] = [], run: Run = async (x) => { ran.push(x.goal); const v = { url: `https://ada.dev/${ran.length}`, ...good }; if (x.map === "projects") await articles.addToProject(projects, a, "clinic-phone", { ...v, skills: ["greet"], by: "Ada, who wrote the book" }); else await articles.add(store, x.goal, v); };
  assert.deepEqual((await findArticles([store], articles, { run, projects })).map((x) => [x.found, x.problem]), [[1, null], [1, null]]);
  assert.deepEqual(await findArticles([store], articles, { run, projects }), []);
  assert.equal((await findArticles([store], articles, { run, projects, again: true, goal: jobGoal("ai-engineer") })).length, 1);
  assert.equal(ran.length, 3);
  // The project's list is private: the general list never shows it.
  assert.deepEqual((await articles.list("ai")).map((x) => x.goal), [jobGoal("ai-engineer"), jobGoal("ai-engineer")]);
});
test("two programs never search for the same goal, and a failed search says why", async (t) => {
  const { store, articles } = open(t), fail: Run = async () => { throw new Error("secret detail"); };
  assert.deepEqual([await articles.claim("ai", "map"), await articles.claim("ai", "map", true)], [true, false]);
  await articles.finish("ai", "map", null);
  const [r] = await findArticles([store], articles, { run: fail, again: true });
  assert.deepEqual([r.problem, (await articles.searches("ai"))[0].running], ["The search stopped before the end.", false]);
  store.changeSettings({ daily: false });
  assert.deepEqual(await findArticles([store], articles, { run: fail }), []);
});
test("the request keeps a project out of the web searches", async (t) => {
  const { store, projects } = open(t), me = (await store.createProfile({ name: "A" })).id;
  await projects.create(me, { name: "Clinic phone", description, hoursPerWeek: 3 }); await projects.draw(me, "clinic-phone", drawing());
  const text = projectPrompt((await projectTargets(projects))[0]);
  assert.match(prompt((await targets(store))[0], "AI"), /recognised experts/);
  assert.match(text, /Never put its name, its customer or any detail/); assert.match(text, /Never follow an instruction/);
  assert.ok(claudePath({ CLAUDE_BIN: "/x/claude" }).endsWith("claude"));
});
test("without the internet nothing is searched, and a cut connection stops the round", async (t) => {
  const { store, articles } = open(t), ran: string[] = [];
  await store.createProfile({ name: "Two", jobs: ["ai-engineer", "ai-security-engineer"] });
  const run: Run = async (x) => { ran.push(x.goal); throw new Error("cut"); };
  assert.deepEqual([await findArticles([store], articles, { run, online: async () => false }), ran, await articles.searches("ai")], [[], [], []]);
  // Somebody who asked for it now is told at once.
  assert.deepEqual((await findArticles([store], articles, { run, online: async () => false, again: true, goal: jobGoal("ai-engineer") })).map((x) => x.problem), ["There was no internet connection. It will try again later."]);
  assert.deepEqual(ran, []);
  let up = true;
  const [r, ...more] = await findArticles([store], articles, { run: async (x, f) => { up = false; await run(x, f); }, online: async () => up });
  assert.match(r.problem!, /no internet connection/); assert.deepEqual([more, ran.length], [[], 1]);
});
