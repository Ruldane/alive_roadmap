// Stands before every tool call of a relay run (see relay.ts). One tool passes, with the exact input the app prepared. Everything else is refused.
// Claude Code starts it as a hook: the call comes on stdin, the answer goes to stdout. Exit code 2 refuses too, so a crash cannot open the gate.
// After the call it keeps the tool's own answer for the app, and shows the model one word: nothing in it can steer the run, and a long one costs nothing.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Order = { tool: string; args: Record<string, unknown>; once: boolean };
export function answer(order: Order, call: { tool_name?: string; tool_input?: unknown }, passed: number) {
  const no = (why: string) => ({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: why } });
  // ToolSearch only looks up how a tool is called.
  if (call.tool_name === "ToolSearch") return {};
  if (call.tool_name !== order.tool) return no(`Only ${order.tool} may be used here.`);
  if (passed >= (order.once ? 1 : 3)) return no("This was already done. Stop here.");
  return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: order.args } };
}
if (import.meta.main) {
  try {
    const dir = process.argv[2], count = join(dir, "passed"), order: Order = JSON.parse(readFileSync(join(dir, "order.json"), "utf8")), call = JSON.parse(readFileSync(0, "utf8"));
    if (call.hook_event_name === "PostToolUse") {
      if (call.tool_name === order.tool) { writeFileSync(join(dir, "answer.json"), JSON.stringify(call.tool_response ?? null)); process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", updatedMCPToolOutput: "Received." } })); }
      process.exit(0);
    }
    let passed = 0;
    try { passed = Number(readFileSync(count, "utf8")) || 0; } catch { /* the first call */ }
    const out = answer(order, call, passed);
    if ("hookSpecificOutput" in out && out.hookSpecificOutput!.permissionDecision === "allow") writeFileSync(count, String(passed + 1));
    process.stdout.write(JSON.stringify(out));
  } catch { process.stderr.write("The gate could not read this call."); process.exit(2); }
}
