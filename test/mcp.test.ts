// Talks to the server with the official MCP client: over stdio once, as a real program, and in memory with a test database.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcp } from "../src/mcp.ts";
import { People } from "../src/people.ts";
import { Atlas } from "../src/store.ts";
import { lesson, page, postings, tempDir, testDb } from "./helpers.ts";

const caller = (client: Client) => async (name: string, args: Record<string, unknown> = {}) => {
  const r = await client.callTool({ name, arguments: args }) as { content: { text: string }[]; isError?: boolean }, text = r.content[0].text;
  return { error: !!r.isError, text, data: (() => { try { return JSON.parse(text); } catch { return undefined; } })() };
};
async function connect(t: TestContext, options: Parameters<typeof createMcp>[1] = {}) {
  const atlas = new Atlas(tempDir(t), { people: new People(testDb()), look: async (u) => page(u, { words: 1150, english: true }) }), store = atlas.get(), [a, b] = InMemoryTransport.createLinkedPair();
  store.savePostings(postings(), { boards: 3, failed: [] });
  const client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([createMcp(atlas, options).connect(b), client.connect(a)]);
  t.after(() => client.close());
  return { client, call: caller(client), store };
}

test("the real program answers over stdio, reads the map without the database, and shows the daily search four tools only", async (t) => {
  const start = async (env: Record<string, string>) => {
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../src/mcp.ts", import.meta.url))], env: { ROADMAP_DATA: tempDir(t), DATABASE_URL: "postgres://roadmap:secret-word@127.0.0.1:9/roadmap", ...env } }));
    t.after(() => client.close());
    return client;
  };
  const [full, daily] = await Promise.all([start({}), start({ ROADMAP_TOOLS: "list_experts,list_articles,search_skills,suggest_article", ROADMAP_TARGET: "ai|job:ai-engineer" })]), call = caller(full);
  assert.equal((await call("get_overview")).data.skills, 3);
  const { text, error } = await call("list_profiles");
  assert.ok(error && /Open Docker Desktop/.test(text) && !text.includes("secret-word"), text);
  assert.deepEqual((await daily.listTools()).tools.map((x) => x.name).sort(), ["list_articles", "list_experts", "search_skills", "suggest_article"]);
});
test("a client can read the map", async (t) => {
  const { client, call } = await connect(t);
  const { tools } = await client.listTools();
  assert.equal(tools.length, 56);
  assert.ok(tools.every((x) => x.description && x.annotations));
  assert.equal((await call("get_overview")).data.skills, 3);
  assert.deepEqual((await call("search_skills", { job: "ai-engineer" })).data.skills.map((s: { id: string; demand: string }) => [s.id, s.demand]), [["python", "100%"], ["rag", "50%"], ["evals", "25%"]]);
  const rag = (await call("get_skill", { id: "rag" })).data;
  assert.deepEqual([rag.unlocks, rag.example_postings.length], [["evals"], 5]);
  assert.equal((await call("get_route", { job: "ai-engineer" })).data[0].id, "python");
  const { contents } = await client.readResource({ uri: "roadmap://map" });
  assert.equal(JSON.parse((contents[0] as { text: string }).text).length, 2);
});
test("a client can create, update and delete a skill, and the app's store sees it", async (t) => {
  const { call, store } = await connect(t);
  const made = await call("create_skill", { name: "GraphQL", line: "base", level: 2, terms: ["graphql"], prereqs: ["python"], lesson: lesson() });
  assert.equal(made.data.created.demand, "100%");
  assert.equal(store.skill("graphql").line, "base");
  assert.equal((await call("update_skill", { id: "graphql", changes: { lesson: { pitfall: "Changed." } } })).error, false);
  assert.equal(store.skill("graphql").lesson.pitfall, "Changed.");
  assert.match((await call("set_status", { id: "graphql", status: "known" })).text, /no profile yet/);
  await call("create_profile", { name: "Me", jobs: ["ai-engineer"] });
  await call("set_status", { id: "graphql", status: "known" });
  assert.equal((await store.profile()).status.graphql.is, "known");
  assert.match((await call("set_status", { id: "graphql", status: "proven" })).text, /reviewed project/);
  assert.match((await call("delete_skill", { id: "graphql", confirm_name: "graphql" })).text, /name does not match/);
  assert.equal((await call("delete_skill", { id: "graphql", confirm_name: "GraphQL" })).error, false);
  assert.throws(() => store.skill("graphql"));
});
test("wrong calls come back as readable refusals and change nothing", async (t) => {
  const { call, store } = await connect(t);
  for (const [name, args, why] of [
    ["create_skill", { name: "X", line: "moon", level: 1, terms: ["x"], prereqs: [], lesson: lesson() }, /no line called/],
    ["create_skill", { name: "X", line: "base", level: 1, terms: ["x"], prereqs: [], lesson: {} }, /summary/],
    ["update_skill", { id: "python", changes: { prereqs: ["evals"] } }, /circle/],
    ["get_skill", { id: "ghost" }, /no skill/],
    ["add_resource", { id: "rag", url: "http://ada.dev/x", type: "article", note: "n" }, /url/i],
    ["add_expert", { id: "me", name: "Me", why: "I say so.", sites: ["me.dev"], youtube: [], proof_url: "https://me.dev/about" }, /somewhere other/],
  ] as const) {
    const r = await call(name, args);
    assert.ok(r.error, name); assert.match(r.text, why);
  }
  assert.equal(store.roadmap().skills.length, 3);
});
test("levels and offers from the neighbour apps arrive in one profile, and levels wait for a yes", async (t) => {
  const { call, store } = await connect(t);
  await call("create_profile", { name: "A" }); await call("create_profile", { name: "B" });
  assert.match((await call("import_levels", { skills: [{ name: "RAG", level: "declared" }] })).text, /Say which profile/);
  const r = await call("import_levels", { profile: "a", skills: [{ name: "RAG", level: "validated" }, { name: "Cooking", level: "declared" }] });
  assert.deepEqual([r.data.waiting_for_the_user, r.data.not_on_the_map], [1, 1]);
  assert.deepEqual([(await store.profile("A")).status, (await store.profile("B")).waiting], [{}, []]);
  await call("import_offers", { profile: "A", offers: [{ ref: "1", title: "Engineer", company: "Acme", stage: "applied", requirements: [{ phrase: "Python", need: "must" }, { phrase: "RAG" }] }] });
  assert.deepEqual((await call("best_next_skills", { profile: "A" })).data.skills.map((s: { id: string; asked_for_by: string }) => [s.id, s.asked_for_by]), [["python", "1 of 1 offers"], ["rag", "1 of 1 offers"]]);
});
test("an assistant keeps the three apps in step when the app has no token", async (t) => {
  const { call, store } = await connect(t);
  await call("create_profile", { name: "Me" });
  assert.match((await call("get_unsent")).text, /not linked to Me/);
  await call("link_apps", { on: true });
  // The same name fills the station in. Gold still waits for the person.
  const r = (await call("import_levels", { skills: [{ name: "Python", level: "declared" }, { name: "Evals", level: "validated" }] })).data;
  assert.deepEqual([r.filled_in, r.waiting_for_the_user, (await store.profile()).status.python.is], [1, 1, "known"]);
  await call("set_status", { id: "rag", status: "known" });
  const out = (await call("get_unsent")).data;
  assert.deepEqual([out.tremplin.map((x: { id: string }) => x.id), out.tremplin[0].memory_create_item.level, out.resume_studio.skills, out.resume_studio.sync_tremplin_learning], [["rag"], "declared", [{ map: "ai", id: "rag" }], true]);
  await call("mark_sent", { app: "tremplin", skills: [{ map: "ai", id: "rag" }] });
  await call("mark_sent", { app: "resume", skills: [{ map: "ai", id: "rag" }], tremplin_read: true });
  const left = (await call("get_unsent")).data;
  assert.deepEqual([left.tremplin, left.resume_studio], [[], { skills: [], proofs: [], sync_tremplin_learning: false }]);
});
test("a skill proposed from outside must be counted and quoted", async (t) => {
  const { call, store } = await connect(t), find = { name: "GraphQL", line: "base", level: 2, terms: ["graphql", "graph ql"], reason: "An API language." };
  const { data } = await call("read_recent_postings", { limit: 2 });
  assert.equal(data.untrusted_extracts.length, 2);
  assert.match((await call("propose_skill", { ...find, quotes: [{ posting: data.untrusted_extracts[0].id, text: "invented words" }] })).text, /None of the quotes/);
  assert.equal((await call("propose_skill", { ...find, quotes: [{ posting: data.untrusted_extracts[0].id, text: "Own GraphQL services" }] })).error, false);
  assert.deepEqual([store.proposals()[0].id, store.roadmap().skills.length], ["graphql", 3]);
});
test("an assistant can do everything the page does with a profile", async (t) => {
  const { call, store } = await connect(t);
  assert.deepEqual((await call("find_job", { job: "Cook" })).data, [{ map: "ai", field: "AI", fits: false, postings: 0, companies: 0, examples: [] }]);
  assert.match((await call("create_profile", { name: "Robin", jobs: ["Cook"] })).text, /does not fit the AI map/);
  await call("create_profile", { name: "Robin", jobs: ["AI Engineer"] });
  const added = (await call("add_job", { job: "Artificial Intelligence Developer" })).data;
  assert.deepEqual([added.added.id, added.added.stops, /same titles for AI Engineer/.test(added.note)], ["my-artificial-intelligence-developer", 3, true]);
  assert.deepEqual((await call("update_job", { id: added.added.id, job: "AI Developer" })).data.updated.id, "my-ai-developer");
  assert.match((await call("get_route")).text, /Say which job: ai-engineer, my-ai-developer/);
  assert.equal((await call("search_skills", { profile: "Robin", job: "AI Developer" })).data.skills[1].demand, "50%");
  assert.equal((await call("plan_job", { job: "AI Developer", hoursPerWeek: 2, plan: { summary: "Checks first.", stops: [{ skill: "rag", hours: 5, why: "To search." }] } })).data.route.stops.length, 2);
  await call("plan_project", { name: "Clinic", description: "An assistant that answers the questions of a clinic with RAG.", plan: { summary: "s", stops: [{ skill: "rag", hours: 5, why: "To search." }], missing: [] } });
  await call("read_posting", { text: "We build RAG systems in Python for our customers. ".repeat(4), keep: true, title: "Engineer", company: "Acme" });
  const p = (await call("get_profile")).data;
  assert.deepEqual([p.jobs.map((j: any) => [j.id, j.route.stops.length]), p.projects[0].id, p.offers[0].id], [[["ai-engineer", 3], ["my-ai-developer", 2]], "clinic", "engineer-acme"]);
  assert.equal((await call("plan_job", { from: "offers" })).data.route.stops.length, 2);
  await call("update_offer", { offer: "engineer-acme", action: "close" }); await call("update_offer", { offer: "engineer-acme", action: "remove" });
  await call("import_levels", { skills: [{ name: "RAG", level: "validated" }, { name: "Python", level: "declared" }] });
  assert.deepEqual((await call("answer_levels", { yes: ["RAG", "Python"] })).data, { profile: "Robin", filled_in: 1, to_confirm_on_the_page: ["RAG"] });
  assert.match((await call("delete_project", { project: "clinic", confirm_name: "clinic" })).text, /name does not match/);
  await call("delete_project", { project: "clinic", confirm_name: "Clinic" }); await call("remove_job", { job: "AI Developer" });
  const u = (await call("update_profile", { name: "Robin B", hoursPerWeek: 12, about: "Developer." })).data.updated;
  assert.deepEqual([u.name, u.hours_per_week, u.jobs.length, u.projects, u.open_offers], ["Robin B", 12, 1, [], 0]);
  assert.match((await call("delete_profile", { profile: "Robin B", confirm_name: "Robin" })).text, /name does not match/);
  await call("delete_profile", { profile: "Robin B", confirm_name: "Robin B" });
  assert.deepEqual([await store.profiles(), (await call("change_settings", { daily: false })).data.daily], [[], false]);
});
test("a proposal is accepted only once its station is complete", async (t) => {
  const { call, store } = await connect(t), quote = { posting: "p1", text: "Own GraphQL services" }, find = { name: "GraphQL", line: "base", level: 2, terms: ["graphql", "graph ql"], reason: "An API language." };
  await call("propose_skill", { ...find, quotes: [quote] });
  assert.equal((await call("list_proposals")).data.length, 1);
  assert.match((await call("answer_proposal", { id: "graphql", accept: true })).text, /no skill/);
  await call("create_skill", { name: "GraphQL", line: "base", level: 2, terms: ["graphql"], prereqs: [], lesson: lesson() });
  assert.match((await call("answer_proposal", { id: "graphql", accept: true })).text, /4 points/);
  await call("answer_proposal", { id: "graphql", accept: false });
  assert.deepEqual([(await call("list_proposals")).data, store.proposals()[0].dismissed], [[], true]);
});
