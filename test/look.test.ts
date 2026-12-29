import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { COLORS, contrast, firstColor, inkOn, shown } from "../public/js/colors.js";
import { startRoadmap } from "../src/coach.ts";
import { Looks } from "../src/look.ts";
import { People } from "../src/people.ts";
import { Projects } from "../src/projects.ts";
import { Atlas } from "../src/store.ts";
import { drawing, tempDir, testDb } from "./helpers.ts";

async function open(t: TestContext) {
  const atlas = new Atlas(tempDir(t), { people: new People(testDb()) }), me = (await startRoadmap(atlas, "ai", { name: "Robin", jobs: ["ai-engineer"] })).id, projects = new Projects(atlas);
  return { atlas, me, projects, looks: new Looks(projects) };
}
test("whatever colour is chosen, the line stands out in the dark and what is written on it can be read", () => {
  const css = readFileSync(new URL("../public/app.css", import.meta.url), "utf8"), night = css.split('[data-look="dark"]')[1].match(/--map: (#[0-9a-f]{6})/)![1], some = [...Object.values(COLORS), ...Array.from({ length: 216 }, (_, n) => `#${[n / 36, (n / 6) % 6, n % 6].map((v) => (Math.floor(v) * 51).toString(16).padStart(2, "0")).join("")}`)];
  for (const c of some) for (const x of [c, shown(c, true)]) {
    if (x !== c) assert.ok(contrast(x, night) >= 5.9, `${c} becomes ${x} in the dark`);
    assert.ok(contrast(x, inkOn(x) === "#fff" ? "#ffffff" : inkOn(x)) >= 4, `on ${x}`);
  }
  assert.equal(shown("#00814f", false), "#00814f");
});
test("a look is kept for one person, and a reset gives the first colours back", async (t) => {
  const { atlas, me, looks } = await open(t), other = (await atlas.people.create("Other")).id;
  assert.deepEqual(await looks.of(me), { mode: null, lines: {} });
  const a = await looks.change(me, { mode: "dark", lines: [{ line: "ai/agents", color: "#00A060" }] }); assert.deepEqual([a.look, a.changed.map((l) => [l.name, l.color, l.chosen])], [{ mode: "dark", lines: { "ai/agents": "#00a060" } }, [["Agents", "#00a060", true]]]);
  await looks.change(me, { mode: "light" }); assert.deepEqual(await looks.of(me), { mode: "light", lines: { "ai/agents": "#00a060" } }, "the mode alone leaves the colours");
  assert.deepEqual(await looks.of(other), { mode: null, lines: {} });
  const back = await looks.change(me, { lines: [{ line: "ai/agents", color: null }] }); assert.deepEqual([back.look.lines, back.changed[0].color], [{}, firstColor("agents")]);
  await looks.change(me, { lines: [{ line: "ai/agents", color: "#00a060" }] }); assert.deepEqual((await looks.change(me, { reset: true })).look, { mode: "light", lines: {} });
});
test("a colour that would be lost is refused, and two that look the same are told", async (t) => {
  const { me, looks } = await open(t), no = (v: object, why: RegExp) => assert.rejects(looks.change(me, v), why), line = "ai/agents";
  await no({ lines: [{ line, color: "#ffffcc" }] }, /too pale/); await no({ lines: [{ line, color: "green" }] }, /six digits/); await no({ lines: [{ line: "ai/ghost", color: "#00814f" }] }, /no line/); await no({}, /what to change/); await no({ mode: "blue" }, /./);
  assert.deepEqual(await looks.of(me), { mode: null, lines: {} });
  const base = (await looks.lines(me)).get("ai")![0]; assert.match((await looks.change(me, { lines: [{ line, color: base.color }] })).notes[0], /almost the same/);
  assert.deepEqual((await looks.change(me, { lines: [{ line, color: null }] })).notes, []);
});
test("the lines of a project have colours too, and a line that is gone takes its colour with it", async (t) => {
  const { me, projects, looks } = await open(t), p = await projects.create(me, { description: "A robot that greets people." }); await projects.draw(me, p.id, drawing()); const line = `projects/${p.id}/talk`;
  await looks.change(me, { lines: [{ line, color: "#cf2030" }] }); assert.deepEqual((await looks.lines(me)).get(`projects/${p.id}`)!.map((l) => [l.name, l.chosen]), [["Talk", true], ["Know", false]]);
  await projects.remove(me, p.id, p.name); assert.deepEqual((await looks.change(me, { mode: "dark" })).look.lines, {});
});
