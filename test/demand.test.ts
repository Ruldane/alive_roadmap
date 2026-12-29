import assert from "node:assert/strict";
import { test } from "node:test";
import { demandOf, MAX_PER_COMPANY_AND_ROLE, read, sample, skillsIn } from "../src/demand.ts";
import { rolesFor } from "../src/jobs.ts";
import { hasTerm, prepare } from "../src/match.ts";
import { posting } from "./helpers.ts";

const has = (text: string, term: string) => hasTerm(prepare(text), term);
test("terms match whole words, with hyphens and spaces alike", () => {
  assert.ok(has("Strong fine-tuning skills", "fine tuning"));
  assert.ok(has("We use C++ and Go.", "C++"));
  assert.ok(!has("JavaScript only", "java"));
  assert.ok(has("model evaluations", "evaluat*"));
  assert.ok(!has("reevaluate", "evaluat*"));
});
test("a term marked = is case sensitive", () => {
  assert.ok(has("RAG pipelines", "=RAG"));
  assert.ok(!has("from rag to riches", "=RAG"));
});
test("a long text and an odd term cannot hang the matcher", () => {
  const start = Date.now();
  assert.equal(has("a".repeat(500_000), "(a+)+$"), false);
  assert.ok(Date.now() - start < 1000);
});
test("a company's own name is not a request for a skill", () => {
  const skills = [{ id: "warehouse", terms: ["snowflake"] }];
  assert.deepEqual(skillsIn("Join Snowflake.", skills, "Snowflake"), []);
  assert.deepEqual(skillsIn("You know Snowflake.", skills, "Acme"), ["warehouse"]);
});
test("one company cannot decide the market, and old postings are left out", () => {
  const many = Array.from({ length: 40 }, (_, n) => posting(n, "x", { company: "Big" }));
  assert.equal(sample(many, "2020-01-01").length, MAX_PER_COMPANY_AND_ROLE);
  assert.equal(sample([posting(1, "x", { posted: "2025-12-31" })], "2026-01-01").length, 0);
});
test("demand is a share, by job, with the number of companies", () => {
  const list = read([posting(1, "python"), posting(2, "python"), posting(3, "none"), posting(4, "python", { roles: ["data-engineer"] })], [{ id: "python", terms: ["python"] }]);
  const d = demandOf("python", list);
  assert.equal(d.overall, 0.75);
  assert.equal(d.byRole["data-engineer"], 1);
  assert.equal(d.byRole["ai-engineer"], 0.667);
  assert.equal(d.companies, 3);
});
test("titles are sorted into jobs", () => {
  assert.deepEqual(rolesFor("Forward Deployed Engineer"), ["forward-deployed-engineer"]);
  assert.deepEqual(rolesFor("Senior AI Engineer"), ["ai-engineer"]);
  assert.deepEqual(rolesFor("AI Recruiter"), []);
  assert.ok(rolesFor("ML Infrastructure Engineer").includes("ai-infrastructure-engineer"));
});
