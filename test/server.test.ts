import assert from "node:assert/strict";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createApp } from "../src/server.ts";
import { Atlas, RoadmapError } from "../src/store.ts";
import { People } from "../src/people.ts";
import type { Runner } from "../src/claudecode.ts";
import type { Neighbours } from "../src/links.ts";
import { type Raw, type Sources } from "../src/openings.ts";
import { Projects } from "../src/projects.ts";
import { deadDb, drawing, FakeModel, posting, postings, tempDir, tempStore, testDb } from "./helpers.ts";

const noOffers: Sources = { read: async () => ({ offers: [], failed: [] }), rates: async () => ({}), page: async () => { throw new Error("no network in a test"); } };
async function open(t: TestContext, { hasKey = true, answers = [] as unknown[], runner = async () => {}, sources = noOffers, neighbours = undefined as Neighbours | undefined, withoutKey = new FakeModel() }: { hasKey?: boolean; answers?: unknown[]; runner?: Runner; sources?: Sources; neighbours?: Neighbours; withoutKey?: FakeModel } = {}) {
  const root = tempStore(t).dir, atlas = new Atlas(root, { people: new People(testDb()) }), store = atlas.get(), me = (await store.createProfile({ name: "Me", jobs: ["ai-engineer"] })).id, model = new FakeModel(...answers);
  const app = createApp({ atlas, model, hasKey, cap: 3, readBoards: async () => ({ maps: [postings()], failed: [], boards: 3 }), runner, sources, neighbours, withoutKey });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  t.after(() => { app.closeAllConnections(); return new Promise((r) => app.close(r)); });
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) => fetch(base + path, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", origin: base, ...headers } });
  return { atlas, store, model, base, post, me };
}
test("the page and its data are served, and no key ever leaves", async (t) => {
  const { base } = await open(t);
  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy")!, /default-src 'self'/);
  const state = await (await fetch(base + "/api/state")).json();
  assert.deepEqual([state.skills.length, state.postings.count, state.stale, state.ai.ready], [3, 120, false, true]);
  assert.deepEqual(Object.keys(state.ai).sort(), ["cap", "ready", "spent"]);
  assert.equal((await (await fetch(base + "/api/skills/rag/postings")).json()).list.length, 60);
});
test("files outside the public folder are never served", async (t) => {
  const { base } = await open(t);
  for (const path of ["/../.env", "/..%2f.env", "/%2e%2e/package.json", "/..%5c.env", "/js/../../src/server.ts"]) {
    const status = await new Promise((r) => { const u = new URL(base); request({ host: u.hostname, port: u.port, path }, (res) => { res.resume(); r(res.statusCode); }).end(); });
    assert.equal(status, 404, path);
  }
});
test("other websites cannot change data or spend money", async (t) => {
  const { store, base, post, me } = await open(t);
  const body = { profile: me, id: "rag", status: "known" };
  assert.equal((await post("/api/status", body, { origin: "https://evil.example" })).status, 403);
  assert.equal((await post("/api/status", body, { "content-type": "text/plain" })).status, 403);
  assert.equal((await fetch(base + "/api/status", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } })).status, 403);
  const status = await new Promise((r) => { const u = new URL(base); request({ host: u.hostname, port: u.port, path: "/api/state", headers: { host: "evil.example" } }, (res) => { res.resume(); r(res.statusCode); }).end(); });
  assert.equal(status, 403);
  assert.deepEqual((await store.profile(me)).status, {});
});
test("marks are saved, wrong ones are refused with a clear message", async (t) => {
  const { store, post, me } = await open(t);
  assert.equal((await post("/api/status", { profile: me, id: "rag", status: "known" })).status, 200);
  assert.equal((await store.profile(me)).status.rag.is, "known");
  const bad = await post("/api/status", { profile: me, id: "ghost", status: "known" });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).message, /no skill "ghost"/);
  assert.equal((await post("/api/route", { profile: me, hoursPerWeek: 0 })).status, 400);
});
test("without a key AI answers say so, and the rest works", async (t) => {
  const { post, me } = await open(t, { hasKey: false });
  const r = await post("/api/explain", { id: "rag", way: "simpler" });
  assert.equal(r.status, 502);
  assert.equal((await r.json()).trouble, "key");
  assert.equal((await (await post("/api/route", { profile: me, hoursPerWeek: 5 })).json()).by, "demand");
});
test("the teacher streams, and keeps the conversation", async (t) => {
  const { post, model } = await open(t, { answers: ["Think of a library."] });
  const r = await post("/api/ask", { id: "rag", question: "Why?", history: [{ role: "assistant", content: "old" }, { role: "user", content: "a" }, { role: "assistant", content: "b" }, { role: "system", content: "bad" }] });
  assert.equal(await r.text(), "Think of a library.");
  assert.deepEqual(model.asked[0].history, [{ role: "user", content: "a" }, { role: "assistant", content: "b" }]);
});
test("an open page hears about a change made by another program, and about a refresh", async (t) => {
  const { store, base, post } = await open(t), stop = new AbortController();
  t.after(() => stop.abort());
  const reader = (await fetch(base + "/api/events", { signal: stop.signal })).body!.pipeThrough(new TextDecoderStream()).getReader();
  let heard = "";
  const until = async (what: string) => { while (!heard.includes(what)) heard += (await reader.read()).value ?? ""; };
  store.updateSkill("rag", { name: "RAG systems" });
  await until('"type":"changed"');
  assert.equal((await post("/api/refresh", {})).status, 202);
  await until('"type":"refreshed"');
  assert.match(heard, /"count":120/);
});
test("the general map holds no personal marks: they need a profile", async (t) => {
  const { store, base, post, me } = await open(t);
  const r = await post("/api/status", { id: "rag", status: "known" });
  assert.deepEqual([r.status, (await r.json()).message.includes("Open a profile first")], [400, true]);
  const other = (await (await post("/api/profile/new", { name: "Other" })).json()).id;
  await post("/api/status", { profile: other, id: "rag", status: "learning" });
  assert.deepEqual([(await store.profile(me)).status, (await store.profile(other)).status.rag.is], [{}, "learning"]);
  const state = await (await fetch(base + "/api/state")).json();
  assert.ok(state.skills.every((s: object) => !("status" in s)));
  assert.equal((await post("/api/status", { profile: me, id: "rag", status: "proven" })).status, 400);
});
test("a pasted posting is kept as an offer of the profile, and only there", async (t) => {
  const { store, post, me } = await open(t, { hasKey: false }), text = posting(1, "We build RAG systems in Python for customers. ").text.repeat(5);
  assert.equal((await (await post("/api/posting", { text })).json()).offer, undefined);
  const { offer } = await (await post("/api/posting", { profile: me, text, title: "Agent Engineer", company: "Acme" })).json();
  assert.equal(offer, "agent-engineer-acme");
  await post("/api/offer", { profile: me, id: offer, open: false });
  assert.equal((await store.profile(me)).offers[0].open, false);
  await post("/api/offer", { profile: me, id: offer, remove: true });
  assert.deepEqual((await store.profile(me)).offers, []);
});
test("a profile is deleted only when its name is typed", async (t) => {
  const { store, post, me } = await open(t);
  assert.equal((await post("/api/person/delete", { profile: me, confirm: "yes" })).status, 400);
  assert.equal((await post("/api/person/delete", { profile: me, confirm: "Me" })).status, 200);
  assert.deepEqual(await store.profiles(), []);
});
test("the neighbour apps say what to do when they are not connected", async (t) => {
  const { post, me } = await open(t);
  for (const path of ["/api/tremplin/levels", "/api/resume/offers"]) assert.match((await (await post(path, { profile: me })).json()).message, /not connected.*\.env/);
});
test("a project is built in the background, and opens with its own profile only", async (t) => {
  let ran = "";
  const { atlas, post, base, me } = await open(t, { hasKey: false, runner: async (x) => { ran = x.target; const [, person, id] = x.target.split("|"); await new Projects(atlas).draw(person, id, drawing()); } }), other = (await (await post("/api/profile/new", { name: "Other" })).json()).id;
  assert.equal((await post("/api/project/new", { profile: me, description: "short" })).status, 400);
  const { id } = await (await post("/api/project/new", { profile: me, description: "Learn to answer the phone of a clinic." })).json(), projects = async (profile: string) => (await fetch(`${base}/api/projects?profile=${profile}`)).json();
  for (let n = 0; n < 50 && (await projects(me))[0].work; n++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([ran, (await projects(me))[0].stations.length, await projects(other)], [`project|${me}|${id}`, 3, []]);
  const goal = `project:${me}:${id}`, list = (profile: string) => fetch(`${base}/api/articles?map=ai&profile=${profile}&goal=${goal}`);
  assert.deepEqual([(await list(me)).status, (await list(other)).status], [200, 403]);
  assert.equal((await post("/api/project/status", { profile: me, id, station: "greet", status: "known" })).status, 200);
  assert.equal((await post("/api/project/status", { profile: other, id, station: "greet", status: "known" })).status, 400);
  await post("/api/project/delete", { profile: me, id });
  assert.deepEqual(await projects(me), []);
});
test("a first project can come before any profile", async (t) => {
  const { post, base } = await open(t, { hasKey: false });
  const made = await (await post("/api/project/new", { person: "Lou", description: "Learn to bake bread at home." })).json();
  assert.equal((await (await fetch(`${base}/api/projects?profile=${made.profile}`)).json())[0].id, made.id);
});
test("an offer goes to both apps on a click, once, and a refusal is said", async (t) => {
  const calls: string[] = [], raw: Raw = { url: "https://jobs.example.com/1", title: "AI Engineer", company: "Acme", places: ["France"], remote: true, pay: { min: 80_000, currency: "EUR", period: "year" }, posted: new Date().toISOString(), text: "You will build AI agents and LLM systems for the team, with the model and the data.", source: "example" };
  let broken = true;
  const app = (name: string) => ({ ready: true, call: async (tool: string) => { calls.push(`${name}:${tool}`); if (tool === "list_candidates") return [{ id: "c" }]; if (tool === "create_application" && broken) throw new RoadmapError("Resume Studio is closed."); return {}; } });
  const { base, post, me } = await open(t, { sources: { ...noOffers, read: async () => ({ offers: [raw, raw], failed: [] }) }, neighbours: { tremplin: app("t"), resume: app("r") } }), state = async () => (await fetch(`${base}/api/openings?profile=${me}`)).json();
  assert.equal((await post("/api/openings/find", { profile: me, map: "ai", job: "ai-engineer" })).status, 202);
  for (let n = 0; n < 50 && (await state()).jobs[0].search?.running !== false; n++) await new Promise((r) => setTimeout(r, 20));
  const { list: [o], jobs } = await state();
  assert.deepEqual([o.title, jobs[0].search.found], ["AI Engineer", 1]);
  assert.deepEqual((await (await post("/api/opening/send", { profile: me, id: o.id })).json()).problems, { resume: "Resume Studio is closed." });
  broken = false;
  assert.deepEqual((await (await post("/api/opening/send", { profile: me, id: o.id })).json()).problems, {});
  assert.deepEqual(calls.filter((c) => /posting|application/.test(c)), ["t:postings_add_posting", "r:create_application", "r:create_application"]);
  assert.deepEqual(Object.keys((await state()).list[0].sent).sort(), ["resume", "tremplin"]);
});
test("without the database the general map is served, with a message for the profiles", async (t) => {
  const app = createApp({ atlas: new Atlas(tempDir(t), { people: new People(deadDb()) }), model: new FakeModel(), hasKey: false, cap: 3 });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  t.after(() => { app.closeAllConnections(); app.close(); });
  const state = await (await fetch(`http://127.0.0.1:${(app.address() as AddressInfo).port}/api/state`)).json();
  assert.deepEqual([state.skills.length, state.people, /Docker Desktop/.test(state.database)], [3, [], true]);
});
test("the page adds a job that fits, refuses one that does not, and shows where the numbers come from", async (t) => {
  const { post, base, me } = await open(t, { hasKey: false }), state = async () => (await (await fetch(`${base}/api/state`)).json()).profiles.find((p: any) => p.id === me);
  const found = await (await post("/api/job/find", { name: "Cook" })).json();
  assert.deepEqual([found.here.fits, found.elsewhere], [false, []]);
  assert.equal((await post("/api/job/add", { profile: me, jobs: ["Cook"] })).status, 400);
  const { added } = await (await post("/api/job/add", { profile: me, jobs: ["AI Developer"] })).json();
  assert.deepEqual(added, ["my-ai-developer"]);
  const job = (await state()).jobs.at(-1);
  assert.deepEqual([job.own, job.postings, job.shares.rag, job.route.stops.length], [true, 120, 0.5, 3]);
  const asked = async (q: string) => fetch(`${base}/api/skills/rag/postings?map=ai&job=${q}`);
  assert.deepEqual([(await (await asked(`my-ai-developer&profile=${me}`)).json()).list.length, (await asked("my-ai-developer")).status], [60, 400]);
  assert.equal((await fetch(`${base}/api/articles?map=ai&goal=job:${me}:my-ai-developer`)).status, 403);
  assert.equal((await post("/api/route", { profile: me, job: "my-ai-developer", hoursPerWeek: 3 })).status, 200);
  await post("/api/job/remove", { profile: me, id: "my-ai-developer" });
  assert.deepEqual((await state()).jobs.map((j: any) => j.id), ["ai-engineer"]);
});
test("the switch links one person, and says what is missing", async (t) => {
  const { base, post, me } = await open(t), state = async () => (await fetch(base + "/api/state")).json();
  assert.match((await (await post("/api/sync", { profile: me })).json()).message, /Keep the three apps in step/);
  assert.equal((await post("/api/link", { profile: me, on: true })).status, 200);
  await post("/api/status", { profile: me, id: "rag", status: "known" });
  const s = await state();
  assert.deepEqual([s.people[0].linked, s.profiles[0].unsent.length, s.apps.tremplin], [true, 1, false]);
  assert.match((await (await post("/api/sync", { profile: me })).json()).message, /not connected/);
});
test("the page turns an offer into a project, for its own person only", async (t) => {
  let asked = "";
  const { atlas, post, base, me } = await open(t, { hasKey: false, runner: async (x) => { asked = x.prompt; } }), other = (await (await post("/api/profile/new", { name: "Other" })).json()).id;
  const [{ id }] = await atlas.people.db.query("insert into openings (person, map, job, url, title, company, place, salary, source, posted, body) values ($1, 'ai', 'ai-engineer', 'https://jobs.example.com/1', 'AI Engineer', 'Acme', 'Remote', 'x', 'x', now(), 'You build RAG here.') returning id", [me]);
  const offer = `fresh:${id}`, read = (profile: string) => fetch(`${base}/api/offer/asks?profile=${profile}&offer=${offer}`);
  const o = await (await read(me)).json();
  assert.deepEqual([o.asks.map((a: { id: string }) => a.id), "text" in o, (await read(other)).status], [["ai/rag"], false, 400]);
  assert.equal((await post("/api/project/from-offer", { profile: other, offer, asks: ["ai/rag"], weeks: 3, hoursPerWeek: 8 })).status, 400);
  assert.equal((await post("/api/project/from-offer", { profile: me, offer, asks: ["ai/rag"], weeks: 3, hoursPerWeek: 8, idea: "" })).status, 200);
  for (let n = 0; n < 50 && !asked; n++) await new Promise((r) => setTimeout(r, 20));
  assert.match(asked, /what the offer asks for/);
});
test("the page plans a session for its own person, without a key too", async (t) => {
  const { post, base, me } = await open(t, { hasKey: false }), other = (await (await post("/api/profile/new", { name: "Other" })).json()).id, see = async (profile: string) => (await fetch(`${base}/api/sessions?profile=${profile}`)).json();
  assert.deepEqual([await see(other), (await see(me)).ready], [{ ready: false, sessions: [] }, true]);
  const { id } = await (await post("/api/session/plan", { profile: me, minutes: 30 })).json();
  assert.equal((await post("/api/session/step", { profile: other, id, step: 0, done: true })).status, 400);
  assert.equal((await post("/api/session/step", { profile: me, id, step: 0, done: true })).status, 200);
  const [s] = (await see(me)).sessions;
  assert.ok(s.id === id && s.steps[0].done && !("passed" in s));
  assert.equal((await post("/api/session/plan", { profile: me, minutes: 2 })).status, 400);
});
test("without a key, an explanation, a document and a question go through Claude Code", async (t) => {
  const missing = (point: number) => ({ point, is: "missing", note: "Not said yet." }), text = "The club wants a site. Data must stay in PostgreSQL. ".repeat(6);
  const withoutKey = new FakeModel({ points: [0, 1, 2, 3].map(missing), next: "Say what it is." }, { title: "Club", brief: "A site for a club.", weeks: null, needs: [{ name: "PostgreSQL", kind: "limit", quote: "Data must stay in PostgreSQL" }] }, { answer: "Python.", stations: ["ai/python"] });
  const { base, post, me, model, atlas } = await open(t, { hasKey: false, withoutKey }), at = { map: "ai", profile: me };
  assert.equal((await post("/api/explanation", { ...at, station: "ai/rag", text: "It finds the right pages and then answers with them." })).status, 200);
  assert.equal((await (await fetch(`${base}/api/explanations?profile=${me}&station=ai/rag`)).json())[0].points.length, 4);
  const read = await (await post("/api/document", { ...at, name: "club.txt", file: Buffer.from(text).toString("base64") })).json(); assert.deepEqual([read.needs.length, read.cut, read.text], [1, false, text.trim()]);
  const { id } = await (await post("/api/project/from-document", { ...at, title: read.title, brief: read.brief, text: read.text, needs: read.needs, hoursPerWeek: 8 })).json(); assert.equal((await new Projects(atlas).get(me, id)).document?.asks[0].id, "postgresql");
  assert.deepEqual((await (await post("/api/question", { ...at, question: "What first?" })).json()).stations.map((s: { name: string }) => s.name), ["Python"]);
  assert.equal(model.asked.length, 0); assert.equal((await post("/api/document", { ...at, name: "a.exe", file: "AAAA" })).status, 400); assert.equal((await post("/api/letter", at)).status, 400, "one count only");
  const state = await (await fetch(`${base}/api/letters?profile=${me}`)).json(); assert.deepEqual([state.ready, state.letters], [false, []]);
});
test("only a document may be large", async (t) => {
  const { post, me } = await open(t, { hasKey: false }), big = "x".repeat(200_000), say = async (path: string, body: object) => (await (await post(path, { map: "ai", profile: me, ...body })).json()).message;
  assert.match(await say("/api/question", { question: big }), /too long/); assert.match(await say("/api/document", { name: "a.exe", file: big }), /Choose a PDF/);
});
test("the look a person chose reaches the page, and the general map keeps its own", async (t) => {
  const { base, post, me } = await open(t), look = async () => (await (await fetch(base + "/api/state")).json()).people[0].look;
  assert.deepEqual(await look(), { mode: null, lines: {} });
  assert.equal((await post("/api/look", { map: "ai", profile: me, mode: "dark", lines: [{ line: "ai/agents", color: "#00a060" }] })).status, 200);
  assert.deepEqual(await look(), { mode: "dark", lines: { "ai/agents": "#00a060" } });
  await post("/api/look", { map: "ai", profile: me, reset: true }); assert.deepEqual(await look(), { mode: "dark", lines: {} });
  assert.equal((await post("/api/look", { map: "ai", mode: "dark" })).status, 400, "without a person there is nothing to keep it with");
});
