// Claude Code, started by the app with the user's own subscription, in a restricted mode: it can search the web, read pages and use the few tools of this server that a task needs. Nothing else.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RoadmapError } from "./store.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
export function claudePath(env = process.env): string {
  if (env.CLAUDE_BIN) return env.CLAUDE_BIN;
  if (process.platform !== "win32") return "claude";
  // npm installs a .cmd file, which cannot be started safely without a shell. The real program is next to it.
  const places = [join(homedir(), ".local", "bin", "claude.exe"), ...(env.PATH ?? env.Path ?? "").split(";").filter(Boolean).flatMap((d) => [join(d, "claude.exe"), join(d, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe")])];
  const found = places.find((p) => existsSync(p));
  if (!found) throw new RoadmapError("Claude Code was not found on this computer. Install it, or put its path in CLAUDE_BIN in the .env file.");
  return found;
}
/** What Claude Code reached before it stopped, in words for the page. */
export const stopped = (said: string) => (/log ?in|auth|credential/i.test(said) ? "Claude Code is not signed in. Run claude in a terminal and sign in." : /limit/i.test(said) ? "Claude Code reached the usage limit of the subscription. It will try again later." : null);

/** `target` is the only thing the run may write to: the MCP server puts it in place of whatever the model says. */
export type Task = { prompt: string; tools: string[]; target: string; minutes?: number };
export type Runner = (task: Task) => Promise<void>;
export const runClaude: Runner = ({ prompt, tools, target, minutes = 15 }) => new Promise((done, failed) => {
  const dir = mkdtempSync(join(tmpdir(), "roadmap-claude-")), config = join(dir, "mcp.json");
  const over = (e?: Error) => { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); if (e) failed(e); else done(); };
  try {
    const { ROADMAP_DATA, DATABASE_URL, ROADMAP_DB_PASSWORD, ROADMAP_DB_PORT } = process.env, pass = Object.fromEntries(Object.entries({ ROADMAP_DATA, DATABASE_URL, ROADMAP_DB_PASSWORD, ROADMAP_DB_PORT }).filter(([, v]) => v));
    writeFileSync(config, JSON.stringify({ mcpServers: { "ai-roadmap": { command: process.execPath, args: [join(ROOT, "src", "mcp.ts")], env: { ...pass, ROADMAP_TOOLS: tools.join(","), ROADMAP_TARGET: target } } } }), { mode: 0o600 });
    // Without these keys Claude Code uses the subscription it is signed in with, never the app's API key.
    const env = { ...process.env };
    for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "TREMPLIN_TOKEN", "RESUME_STUDIO_TOKEN", "CLAUDECODE"]) delete env[k];
    const child = spawn(claudePath(), ["-p", "--restricted", "--strict-mcp-config", "--mcp-config", config, "--tools", "WebSearch,WebFetch", "--allowedTools", ["WebSearch", "WebFetch", ...tools.map((n) => `mcp__ai-roadmap__${n}`)].join(","), "--no-session-persistence", "--model", process.env.ROADMAP_CLAUDE_MODEL || "sonnet", "--output-format", "json"],
      { cwd: dir, env, windowsHide: true, timeout: minutes * 60_000 });
    let out = "", complaint = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { complaint = (complaint + d).slice(-400); });
    child.stdin.on("error", () => {});
    child.stdin.end(prompt);
    child.on("error", () => over(new RoadmapError("Claude Code could not be started.")));
    child.on("close", (code) => {
      let answer: { is_error?: boolean; result?: unknown } = {};
      try { const v = JSON.parse(out); answer = Array.isArray(v) ? v.at(-1) : v; } catch { /* no answer to read */ }
      if (code === 0 && !answer.is_error) return over();
      const said = String(answer.result ?? "").slice(0, 200);
      over(new RoadmapError(stopped(said) ?? `Claude Code stopped before the end${code === null ? " (too long)" : ""}.`, { cause: `code ${code}: ${said || complaint.trim() || "it said nothing"}` }));
    });
  } catch (e) { over(e as Error); }
});
/** A laptop that sleeps still wakes this program for a moment, with the network off. A search started then only fails. */
export const internet = () => fetch("https://api.anthropic.com", { method: "HEAD", signal: AbortSignal.timeout(8000) }).then(() => true, () => false);
