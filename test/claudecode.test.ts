import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { ModelError } from "../src/claude.ts";
import { ClaudeCode } from "../src/claudecode.ts";

type Go = NonNullable<ConstructorParameters<typeof ClaudeCode>[0]>;
type Call = Parameters<Go>[0];
const fake = (...answers: object[]) => { const calls: Call[] = []; return { calls, model: new ClaudeCode((async (c: Call) => { calls.push(c); return answers.shift(); }) as Go) }; };
const ask = { system: "Be short.", user: "Hello", effort: "low" as const }, shape = z.object({ n: z.number().max(3) });

test("a question to Claude Code has no tool, and its rules travel in a file", async () => {
  const { calls, model } = fake({ result: "Hi." }), seen: string[] = [];
  assert.equal(await model.text({ ...ask, history: [{ role: "user", content: "Before" }] }, (x) => seen.push(x)), "Hi."); assert.deepEqual(seen, ["Hi."]);
  const args = calls[0].args((f) => `/tmp/${f}`); assert.equal(args[args.indexOf("--tools") + 1], ""); assert.equal(args[args.indexOf("--system-prompt-file") + 1], "/tmp/system.txt"); assert.deepEqual(calls[0].files, { "system.txt": "Be short." });
  assert.match(calls[0].prompt, /<user>\nBefore\n<\/user>[\s\S]*Hello$/); assert.ok(!args.includes("Hello"));
});
test("an answer that breaks the shape gets one more try, then stops", async () => {
  const good = fake({ structured_output: { n: 9 } }, { structured_output: { n: 2 } }); assert.deepEqual(await good.model.json(ask, shape), { n: 2 }); assert.match(good.calls[1].prompt, /broke these limits[\s\S]*n: /);
  const args = good.calls[0].args((f) => f), schema = JSON.parse(args[args.indexOf("--json-schema") + 1]); assert.deepEqual([schema.type, "$schema" in schema], ["object", false]);
  const bad = fake({ structured_output: { n: 9 } }, {}); await assert.rejects(bad.model.json(ask, shape), ModelError); assert.equal(bad.calls.length, 2);
  await assert.rejects(fake({}).model.text(ask), ModelError);
});
