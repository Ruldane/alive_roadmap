import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import type { Order } from "../src/gate.ts";
import { askEither, ClaudeNeighbour, codexAnswer, codexPath, codexServers, neighbours, textOf, whyNot } from "../src/relay.ts";
import { tempDir } from "./helpers.ts";

const write: Order = { tool: "mcp__tremplin__memory_create_item", args: { kind: "skill", title: "RAG" }, once: true };
test("the gate lets one tool through, once, with the input of the app", (t) => {
  const dir = tempDir(t), gate = fileURLToPath(new URL("../src/gate.ts", import.meta.url)), ask = (call: object) => JSON.parse(execFileSync(process.execPath, [gate, dir], { input: JSON.stringify(call) }).toString() || "{}").hookSpecificOutput;
  writeFileSync(join(dir, "order.json"), JSON.stringify(write));
  assert.equal(ask({ tool_name: "mcp__tremplin__account_delete_data", tool_input: {} }).permissionDecision, "deny");
  assert.equal(ask({ tool_name: "Bash", tool_input: { command: "x" } }).permissionDecision, "deny");
  assert.equal(ask({ tool_name: "ToolSearch", tool_input: {} }), undefined);
  // What the model wrote is replaced.
  assert.deepEqual(ask({ tool_name: write.tool, tool_input: { kind: "skill", title: "Something else" } }), { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: write.args });
  assert.equal(ask({ tool_name: write.tool, tool_input: write.args }).permissionDecision, "deny");
  // The answer goes to the app, and the model reads one word.
  assert.equal(ask({ hook_event_name: "PostToolUse", tool_name: "ToolSearch", tool_response: "x" }), undefined);
  assert.equal(existsSync(join(dir, "answer.json")), false);
  assert.equal(ask({ hook_event_name: "PostToolUse", tool_name: write.tool, tool_response: [{ type: "text", text: "{\"ok\":true}" }] }).updatedMCPToolOutput, "Received.");
  assert.equal(textOf(JSON.parse(readFileSync(join(dir, "answer.json"), "utf8"))), "{\"ok\":true}");
});
test("a gate that cannot read its order stays closed", (t) => {
  assert.throws(() => execFileSync(process.execPath, [fileURLToPath(new URL("../src/gate.ts", import.meta.url)), tempDir(t)], { input: "{}", stdio: "pipe" }), (e: { status: number }) => e.status === 2);
});
test("the app reads the tool's answer, one run at a time, and asks for the candidate once", async () => {
  const orders: Order[] = [];
  let open = 0, most = 0;
  const ask = async (o: Order) => { orders.push(o); most = Math.max(most, ++open); await new Promise((r) => setTimeout(r, 5)); open--; return o.tool.endsWith("skills_get_graph") ? "{\"ok\":true,\"data\":{\"nodes\":[]}}" : o.tool.endsWith("list_candidates") ? "[{\"id\":\"c\"}]" : "{\"ok\":false}"; };
  const tremplin = new ClaudeNeighbour("tremplin", ask), resume = new ClaudeNeighbour("resume", ask);
  const [graph] = await Promise.all([tremplin.call("skills_get_graph"), resume.call("list_candidates")]);
  await resume.call("list_candidates");
  assert.deepEqual([graph, most, orders.map((o) => [o.tool, o.once])], [{ nodes: [] }, 1, [["mcp__tremplin__skills_get_graph", false], ["mcp__resume-studio__list_candidates", false]]]);
  await tremplin.call("memory_list_items").catch(() => {});
  assert.equal(orders.at(-1)!.once, false);
  await assert.rejects(tremplin.call("memory_create_item"), /Tremplin could not do this/);
  assert.equal(orders.at(-1)!.once, true);
});
test("what stopped a run is said plainly", () => {
  const line = (x: object) => JSON.stringify(x);
  assert.match(whyNot(line({ type: "result", is_error: true, result: "Please run /login" }), write).message, /not signed in/);
  assert.match(whyNot(line({ type: "result", result: "I could not find it." }), write).message, /Tremplin did not answer through Claude Code/);
  assert.match(whyNot([line({ message: { content: [{ type: "tool_use", id: "1", name: write.tool }] } }), line({ message: { content: [{ type: "tool_result", tool_use_id: "1", is_error: true, content: "429: wait 30 s" }] } })].join("\n"), write).message, /could not do this: 429/);
});
test("Codex takes over only when Claude Code never made the call", async () => {
  const signedOut = whyNot(JSON.stringify({ type: "result", is_error: true, result: "Please run /login" }), write), unsure = whyNot("", write), codex = async () => "codex";
  assert.equal(await askEither(async () => { throw signedOut; }, codex)(write), "codex");
  await assert.rejects(askEither(async () => { throw unsure; }, codex)(write), /did not answer/);
  await assert.rejects(askEither(async () => { throw signedOut; }, async () => codexAnswer("", write))(write), /Claude Code is not signed in/);
});
test("what Codex sent is compared with the order", () => {
  const event = (over: object) => JSON.stringify({ type: "item.completed", item: { type: "mcp_tool_call", server: "tremplin", tool: "memory_create_item", arguments: write.args, result: { content: [{ type: "text", text: "{}" }] }, error: null, status: "completed", ...over } });
  assert.equal(codexAnswer(`noise\n${event({})}`, write), "{}");
  assert.throws(() => codexAnswer(event({ arguments: { kind: "skill", title: "Other" } }), write), /word for word/);
  assert.throws(() => codexAnswer(event({ result: null, error: { message: "Refused." }, status: "failed" }), write), /could not do this: Refused/);
  assert.throws(() => codexAnswer(event({ tool: "account_delete_data" }), write), /did not reach/);
  assert.deepEqual(codexServers('[mcp_servers.tremplin]\nurl = "x"\n[mcp_servers.tremplin.tools.a]\n[mcp_servers."resume-studio"]\n'), ["tremplin", "resume-studio"]);
  assert.equal(codexPath({ ...process.env, CLAUDE_BIN: "none" }), null, "a trial never reaches the user's own apps");
});
test("a token comes first, and no Claude Code means no messenger", () => {
  assert.equal(neighbours({ CLAUDE_BIN: process.execPath, TREMPLIN_TOKEN: "x" }).tremplin.relayed, undefined);
  assert.equal(neighbours({ CLAUDE_BIN: process.execPath, TREMPLIN_TOKEN: "x" }).resume.relayed, true);
  if (process.platform === "win32") assert.equal(neighbours({ CLAUDE_BIN: "none" }).resume.ready, false);
});
