import assert from "node:assert/strict";
import { test } from "node:test";
import { Claude, costOf, ModelError } from "../src/claude.ts";
import { acceptProposal, dismissProposal, planRoute, quiz, readPosting, scout } from "../src/coach.ts";
import { FakeModel, lesson, page, tempStore } from "./helpers.ts";

const want = { from: "job" as const, hoursPerWeek: 5 };
test("without a key the route follows demand and prerequisites", async (t) => {
  const store = tempStore(t), me = (await store.createProfile({ name: "Me", jobs: ["ai-engineer"] })).id, r = await planRoute(null, store, me, want);
  assert.deepEqual([r.by, r.stops.map((s) => s.skill)], ["demand", ["python", "rag", "evals"]]);
  assert.deepEqual((await store.profile(me)).jobs[0].route, r);
});
test("a planned route drops invented skills and puts prerequisites first", async (t) => {
  const store = tempStore(t);
  const model = new FakeModel({ summary: "Go.", stops: [{ skill: "evals", hours: 5, why: "a" }, { skill: "telepathy", hours: 5, why: "b" }, { skill: "rag", hours: 9, why: "c" }] });
  const r = await planRoute(model, store, (await store.createProfile({ name: "Me", jobs: ["ai-engineer"] })).id, { ...want, about: "I write \"Java\"." });
  assert.deepEqual(r.stops.map((s) => [s.skill, s.hours]), [["rag", 9], ["evals", 5]]);
  assert.match(model.asked[0].user, /I write/);
});
const text = "We need an engineer who builds RAG systems in Python for our customers. ".repeat(4);
test("a posting reading keeps only skills of the map and quotes that are really there", async (t) => {
  const store = tempStore(t);
  const r = await readPosting(new FakeModel({ title: "Engineer", company: "Acme", verdict: "Close.", notOnMap: ["Rust"], skills: [
    { id: "rag", need: "must", quote: "builds RAG systems" }, { id: "python", need: "plus", quote: "ten years of Python" }, { id: "ghost", need: "must", quote: "engineer" }, { id: "rag", need: "plus", quote: "x" }] }), store, text);
  assert.deepEqual(r.skills, [{ id: "rag", need: "must", quote: "builds RAG systems" }, { id: "python", need: "plus" }]);
  assert.deepEqual((await readPosting(null, store, text)).skills.map((s) => s.id), ["python", "rag"]);
  await assert.rejects(readPosting(null, store, "AI Engineer"), /whole posting/);
});
test("shuffled quiz options still point at the right answer", async (t) => {
  const q = { situation: "s", question: "q", options: ["right", "b", "c", "d"], right: 0, because: "r" };
  const out = await quiz(new FakeModel({ questions: [q, q, q] }), tempStore(t).skill("rag"));
  for (const x of out.questions) { assert.equal(x.options[x.right], "right"); assert.equal(new Set(x.options).size, 4); }
});

const find = (over = {}) => ({ name: "GraphQL", line: "base", level: 2, terms: ["graphql", "graph ql"], reason: "Asked for a lot.", quotes: [{ posting: 0, text: "Own GraphQL services" }], ...over });
test("the scout keeps only finds that the postings confirm", async (t) => {
  const store = tempStore(t);
  const found = await scout(new FakeModel({ finds: [find(), find({ name: "Telepathy", terms: ["telepathy", "mind reading"] }), find({ name: "Lies", quotes: [{ posting: 0, text: "Own the moon" }] }), find({ name: "Lost", line: "moon" }), find({ name: "RAG" })] }), store);
  assert.deepEqual(found.map((f) => [f.id, f.demand.overall]), [["graphql", 1]]);
  assert.equal(store.roadmap().skills.length, 3, "nothing is added without a yes");
  dismissProposal(store, "graphql");
  assert.equal((await scout(new FakeModel({ finds: [find()] }), store)).length, 0, "a dismissed find does not come back");
});
test("an accepted proposal is added with only the links that pass", async (t) => {
  const store = tempStore(t, (u) => (u.includes("dead") ? page(u, { status: 404, problem: "The page answers with error 404." }) : page(u)));
  await scout(new FakeModel({ finds: [find()] }), store);
  const answer = `Here:\nRESOURCE | docs | https://ada.dev/graphql | Good.\nRESOURCE | article | https://ada.dev/dead | Gone.\nRESOURCE | video | https://random.blog/x | Unknown.`, second = "RESOURCE | docs | https://ada.dev/graphql | Again.\nRESOURCE | article | https://ada.dev/more | Deeper.";
  const at = (...points: number[]) => points.map((point) => ({ point, where: "a heading" })), six = lesson({ learn: ["one", "two", "three", "four", "five"] });
  const model = new FakeModel({ lesson: six, prereqs: ["python", "ghost"] }, answer, { sources: [{ page: 0, covers: at(0, 1, 5), more: false }] }, second, { sources: [{ page: 0, covers: at(3, 4), more: false }] });
  const r = await acceptProposal(model, store, "graphql");
  assert.doesNotMatch(model.asked[3].user, /- one/, "the second round asks only for what is open");
  assert.deepEqual([r.kept, r.refused, r.skill.prereqs, r.skill.resources[0].url], [2, 2, ["python"], "https://ada.dev/graphql"]);
  assert.deepEqual([r.skill.lesson.learn, r.skill.resources[1].covers!.map((c) => c.point)], [["one", "two", "four", "five"], [2, 3]], "a point nobody teaches is left out");
  assert.equal(store.proposals().length, 0);
});

test("a skill that no source teaches is not added, and its proposal stays", async (t) => {
  const store = tempStore(t);
  await scout(new FakeModel({ finds: [find()] }), store);
  await assert.rejects(acceptProposal(new FakeModel({ lesson: lesson(), prereqs: [] }, "Nothing.", "Nothing."), store, "graphql"), /No recognised source/);
  assert.deepEqual([store.proposals().length, store.roadmap().skills.some((s) => s.id === "graphql")], [1, false]);
});

// The Anthropic client, replaced by one that plays back prepared messages.
type Sent = { model: string; fallbacks: unknown; messages: unknown[] };
function client(...messages: { stop_reason: string; content?: object[]; usage?: object }[]) {
  const sent: Sent[] = [];
  const stream = (body: Sent) => {
    sent.push(structuredClone(body));
    const m = messages.shift()!, message = { model: "claude-opus-5-6", content: [], usage: { input_tokens: 1000, output_tokens: 1000 }, ...m };
    return { async *[Symbol.asyncIterator]() { yield { type: "message_start", message }; for (const b of message.content as { text: string }[]) yield { type: "content_block_delta", delta: { type: "text_delta", text: b.text } }; }, finalMessage: async () => message };
  };
  return { sent, api: { beta: { messages: { stream } } } as never };
}
const say = (text: string, stop_reason = "end_turn") => ({ stop_reason, content: [{ type: "text", text }] });
const ask = { system: "s", user: "u", effort: "low" as const };
test("answers stream, continue after a pause, and are paid for", async () => {
  const c = client(say("Hel", "pause_turn"), say("lo")), claude = new Claude("k", 1, c.api), pieces: string[] = [];
  assert.equal(await claude.text(ask, (p) => pieces.push(p)), "Hello");
  assert.deepEqual(pieces, ["Hel", "lo"]);
  assert.deepEqual([c.sent[0].model, c.sent[0].fallbacks, c.sent[1].messages.length], ["claude-opus-5-6", "default", 2]);
  assert.equal(claude.spent.toFixed(3), "0.048");
});
test("no key, a refusal, a cut answer and the spending cap each say what to do", async () => {
  const trouble = (t: string) => (e: unknown) => e instanceof ModelError && e.trouble === t;
  await assert.rejects(new Claude(undefined, 1).text(ask), trouble("key"));
  await assert.rejects(new Claude("k", 1, client(say("", "refusal")).api).text(ask), trouble("refused"));
  await assert.rejects(new Claude("k", 1, client(say("Hal", "max_tokens")).api).text(ask), trouble("cut"));
  const c = client(say("a"), say("b")), poor = new Claude("k", 0.01, c.api);
  await poor.text(ask);
  await assert.rejects(poor.text(ask), trouble("budget"));
  assert.equal(c.sent.length, 1);
});
test("web searches are part of the cost", () => {
  assert.equal(costOf({ input_tokens: 1e6, output_tokens: 0, server_tool_use: { web_search_requests: 3 } }).toFixed(2), "4.03");
});
