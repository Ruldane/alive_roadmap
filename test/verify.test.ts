import assert from "node:assert/strict";
import { test } from "node:test";
import { monthsAgo, refusal } from "../src/rules.ts";
import { expertFor, look, readHtml } from "../src/verify.ts";
import { experts, page } from "./helpers.ts";

test("dates, title and author come from structured data first", () => {
  const e = readHtml(`<title>Ignored</title><meta property="og:title" content="Evals &amp; you"><script type="application/ld+json">{"datePublished":"2026-03-04T10:00:00Z","dateModified":"2026-05-06","author":[{"@type":"Person","name":"Ada L"}]}</script>`);
  assert.deepEqual([e.title, e.author, e.published, e.updated, e.dateFrom], ["Evals & you", "Ada L", "2026-03-04", "2026-05-06", "structured data"]);
});
test("a date printed on the page is read, an absent one is not invented", () => {
  assert.equal(readHtml("<title>T</title><p>Last updated on June 3rd, 2026</p>").updated, "2026-06-03");
  const none = readHtml("<title>T</title><p>Hello</p>");
  assert.equal(none.published ?? none.updated, undefined);
});
test("the words are counted in the text, not in the card of another article", () => {
  assert.ok(readHtml(`<main><p>${"the plan of a team ".repeat(100)}</p><article>Read next</article></main>`).words! > 300);
});
test("only pages of recognised experts are accepted", () => {
  assert.equal(refusal(page("https://blog.ada.dev/x"), experts), undefined);
  assert.match(refusal(page("https://notada.dev/x"), experts)!, /does not belong/);
  assert.match(refusal(page("https://ada.dev.evil.com/x"), experts)!, /does not belong/);
  assert.match(refusal(page("http://ada.dev/x"), experts)!, /does not belong/);
  assert.match(refusal(page("https://bob.github.io/other"), experts)!, /does not belong/);
  assert.equal(expertFor({ url: "https://bob.github.io/book/1" }, experts)?.id, "bob");
});
test("old, undated and little-watched resources are refused", () => {
  assert.match(refusal(page("https://ada.dev/x", { published: monthsAgo(25) }), experts)!, /Too old/);
  assert.match(refusal(page("https://ada.dev/x", { published: undefined }), experts)!, /No date/);
  assert.equal(refusal(page("https://ada.dev/x", { published: "2019-01-01", updated: monthsAgo(1) }), experts), undefined);
  const video = (views: number, handle = "adateaches") => page("https://www.youtube.com/watch?v=1", { handle, views });
  assert.equal(refusal(video(10_000), experts), undefined);
  assert.match(refusal(video(9_999), experts)!, /9999 views/);
  assert.match(refusal(video(1e6, "random"), experts)!, /not on the list/);
});
test("a site that says it is asked too much is left alone", async (t) => {
  let asked = 0;
  t.mock.method(globalThis, "fetch", async () => { asked++; return new Response("slow down", { status: 429 }); });
  const [a, b] = await Promise.all([look("https://busy.example.com/1"), look("https://busy.example.com/2")]);
  assert.deepEqual([a.status, b.status, asked], [429, 429, 1]);
});
test("pages of one site are opened one at a time", async (t) => {
  let now = 0, most = 0;
  t.mock.method(globalThis, "fetch", async () => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 20)); now--; return new Response("<title>T</title>"); });
  await Promise.all([1, 2, 3].map((n) => look(`https://calm.example.com/${n}`)));
  assert.equal(most, 1);
});
