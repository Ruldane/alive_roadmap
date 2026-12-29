import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Articles } from "../src/articles.ts";
import { startRoadmap } from "../src/coach.ts";
import { findOpenings } from "../src/daily.ts";
import { forApps, inEuros, isFresh, languageOf, Openings, openToFrance, payIn, payText, PER_JOB, readJobPage, refusal, wants, type Raw } from "../src/openings.ts";
import { People } from "../src/people.ts";
import { Projects } from "../src/projects.ts";
import { Atlas } from "../src/store.ts";
import { drawing, postings, tempDir, testDb } from "./helpers.ts";

const RATES = { USD: 1.07, GBP: 0.84 }, text = "You will build AI agents and LLM systems with the team. We evaluate the model and we ship to customers.";
const raw = (n: number, over: Partial<Raw> = {}): Raw => ({ url: `https://jobs.example.com/${n}`, title: "AI Engineer", company: `Company ${n}`, places: ["Europe"], remote: true, pay: { min: 80_000, max: 100_000, currency: "EUR", period: "year" }, posted: new Date().toISOString(), text, source: "example", ...over });
async function open(t: TestContext, offers: Raw[] = [], jobs = ["ai-engineer"]) {
  const atlas = new Atlas(tempDir(t), { people: new People(testDb()) });
  atlas.get().savePostings(postings(), { boards: 3, failed: [] });
  const me = (await startRoadmap(atlas, "ai", { name: "Robin", jobs })).id, asked: string[][] = [];
  return { atlas, me, projects: new Projects(atlas), articles: new Articles(atlas.people.db), asked, openings: new Openings(atlas.people.db, { read: async (names) => { asked.push(names); return { offers, failed: [] }; }, rates: async () => RATES, page: async (url) => raw(99, { url }) }) };
}
test("an offer must pass every rule", () => {
  const no = (over: Partial<Raw>) => refusal(raw(1, over), RATES) ?? "kept";
  assert.equal(no({}), "kept");
  assert.match(no({ posted: new Date(Date.now() - 25 * 3_600_000).toISOString() }), /more than 24 hours/); assert.match(no({ posted: "" }), /does not say when/);
  assert.match(no({ remote: false }), /fully remote/); assert.match(no({ title: "AI Engineer (Hybrid)" }), /fully remote/);
  assert.match(no({ places: ["United States"] }), /Not open to somebody in France/); assert.match(no({ places: [] }), /no place is given/);
  assert.match(no({ pay: null }), /No yearly or monthly salary/); assert.match(no({ pay: { min: 64_000, max: 90_000, currency: "EUR", period: "year" } }), /minimum is €65,000/);
  assert.match(no({ pay: { min: 68_000, currency: "USD", period: "year" } }), /Paid from about €63,551/); assert.equal(no({ pay: { min: 5_500, currency: "EUR", period: "month" } }), "kept");
  assert.match(no({ pay: { min: 900_000, currency: "XYZ", period: "year" } }), /rate of XYZ/);
  assert.match(no({ text: "Du wirst mit dem Team die Systeme bauen und wir suchen eine Person für das Produkt und die Kunden." }), /not written in English or French/);
  assert.match(no({ text: `${text} You are fluent in German and English.` }), /another language/); assert.equal(no({ text: `${text} German is a plus, fluent or not.` }), "kept");
});
test("places, days, salaries and languages are read the way pages write them", () => {
  assert.deepEqual([["Remote, France"], ["EMEA"], ["Remote - EU"], ["Worldwide"], ["Germany", "France"], ["Remote, United Kingdom"], ["US only"], ["Remote, AMER"]].map(openToFrance), [true, true, true, true, true, false, false, false]);
  const now = Date.parse("2026-05-10T09:00:00Z");
  assert.deepEqual(["2026-05-10", "2026-05-09", "2026-05-08", "2026-05-09T08:00:00Z", "2026-05-09T10:00:00Z", "2026-05-12"].map((d) => isFresh(d, now)), [true, true, false, false, true, false]);
  assert.deepEqual(payIn("The range is €80,000 - €100,000 a year."), { min: 80_000, max: 100_000, currency: "EUR", period: "year" });
  assert.deepEqual([payIn("80k to 95k €")?.min, payIn("$150K – $180K")?.currency, payIn("Salaire : 65 000 € à 75 000 €")?.max], [80_000, "USD", 75_000]);
  assert.deepEqual([payIn("$60 - $90 per hour"), payIn("We raised $100,000,000 in 2026"), payIn("CAD $120,000 - $150,000"), payIn("5,000 to 10,000 users")], [null, null, null, null]);
  assert.deepEqual([languageOf(text), languageOf("Vous rejoignez une équipe avec des clients dans le monde et vous travaillez pour nous.")], ["en", "fr"]);
  assert.equal(payText({ min: 90_000, max: 120_000, currency: "USD", period: "year" }, RATES), "$90,000 to $120,000 a year, from about €84,000 a year");
  assert.equal(inEuros({ min: 84_000, currency: "GBP", period: "year" }, RATES), 100_000);
});
test("a job page is read from what it tells search engines", () => {
  const job = { "@type": "JobPosting", title: "AI Engineer", datePosted: "2026-05-10", hiringOrganization: { name: "Acme &amp; Co" }, jobLocationType: "TELECOMMUTE", applicantLocationRequirements: [{ "@type": "Country", name: "FR" }], baseSalary: { currency: "EUR", value: { minValue: 80000, maxValue: 90000, unitText: "YEAR" } }, description: "<p>You will build.</p>" };
  const page = (x: object) => `<script type="application/ld+json">${JSON.stringify({ "@graph": [x] })}</script>`, o = readJobPage("https://jobs.example.com/1", page(job));
  assert.deepEqual([o.title, o.company, o.places, o.remote, o.pay?.min, o.posted, o.text], ["AI Engineer", "Acme & Co", ["France"], true, 80_000, "2026-05-10", "You will build."]);
  assert.equal(readJobPage("https://x.com/1", page({ ...job, jobLocationType: undefined })).remote, false);
  assert.throws(() => readJobPage("https://x.com/1", "<p>We hire</p>"), /can check/);
});
test("each offer goes to one job only, and never comes back", async (t) => {
  const many = Array.from({ length: 14 }, (_, n) => raw(n)), { atlas, me, projects, openings } = await open(t, [...many, raw(3), raw(50, { company: "Company 3", title: "AI Engineer (m/w/d)" }), raw(60, { title: "Cook" })], ["ai-engineer", "AI Developer"]), list = await wants(atlas, projects, me);
  assert.equal((await openings.collect(list)).found, 2 * PER_JOB);
  const all = await openings.list(me);
  assert.deepEqual([new Set(all.map((o) => o.url)).size, all.filter((o) => o.job === "ai-engineer").length, all.some((o) => o.title === "Cook")], [10, 5, false]);
  await atlas.people.db.query("update openings set found = current_date - 1");
  assert.equal((await openings.collect(list)).found, 4, "the next day brings only those never shown");
  await openings.hide(me, all[0].id);
  assert.equal((await openings.collect(list)).found, 0, "a hidden offer does not come back");
});
test("the boards are read first, and Claude looks only for the jobs still short", async (t) => {
  const { me, projects, openings, articles, asked } = await open(t, [raw(1), raw(2), raw(3)], ["ai-engineer", "ml-engineer"]), ran: string[] = [];
  const run = async (x: { prompt: string; target: string }) => { ran.push(x.prompt); assert.equal(x.target, `openings|${me}`); };
  assert.deepEqual((await findOpenings(projects, openings, articles, { run })).map((x) => x.found), [3, 0]);
  assert.deepEqual([ran.length, /ml-engineer/.test(ran[0]), /"ai-engineer"/.test(ran[0]), asked[0].length], [1, true, false, 2]);
  assert.deepEqual(await findOpenings(projects, openings, articles, { run }), [], "once a day");
  assert.equal((await findOpenings(projects, openings, articles, { run, again: true, person: me, job: "ml-engineer" })).length, 1);
  projects.atlas.get().changeSettings({ offers: false });
  await projects.atlas.people.db.query("update searches set day = current_date - 1");
  assert.deepEqual(await findOpenings(projects, openings, articles, { run }), []);
});
test("a project has offers only when it leads to a job", async (t) => {
  const { atlas, me, projects } = await open(t, []), a = await projects.create(me, { name: "Bread", description: "Bake bread at home." }), b = await projects.create(me, { name: "Data job", description: "Become a data engineer." });
  await projects.draw(me, a.id, drawing()); await projects.draw(me, b.id, drawing({ job: "Data Engineer" }));
  const list = await wants(atlas, projects, me);
  assert.deepEqual(list.map((w) => [w.map, w.job]), [["ai", "ai-engineer"], ["projects", "data-job"]]);
  assert.deepEqual([list[1].fits("Senior Data Engineer", ""), list[1].fits("Cook", "")], [true, false]);
});
test("both apps get the facts first", () => {
  const x = forApps({ id: 1, map: "ai", job: "ai-engineer", url: "https://a.dev/1", title: "AI Engineer", company: "Acme", place: "Remote, Europe", salary: "€80,000 a year", source: "x", posted: "2026-05-10T08:00:00.000Z", found: "2026-05-10", sent: {}, body: "Build." });
  assert.match(x.tremplin.text, /Acme\nRemote, Europe\nSalary: €80,000 a year\nPublished: 2026-05-10\nLink: https:\/\/a.dev\/1\n\nBuild\./);
  assert.deepEqual(Object.keys(x.resume).sort(), ["company", "location", "notes", "text", "title"]);
});
