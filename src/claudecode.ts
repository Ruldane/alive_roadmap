// Claude Code, started by the app with the user's own subscription, in a restricted mode: it can search the web, read pages and use the few tools of this server that a task needs. Nothing else.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { ModelError, type Ask, type Model } from "./claude.ts";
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
type Said = { is_error?: boolean; result?: unknown; structured_output?: unknown };
type Start = { files: Record<string, string>; args: (at: (file: string) => string) => string[]; prompt: string; minutes: number; signal?: AbortSignal };
/** One run, in an empty folder that goes away with it. The files can hold private text: only this user can read them. */
const start = ({ files, args, prompt, minutes, signal }: Start) => new Promise<Said>((done, failed) => {
  const dir = mkdtempSync(join(tmpdir(), "roadmap-claude-"));
  const over = (e: Error | null, said: Said = {}) => { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); if (e) failed(e); else done(said); };
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text, { mode: 0o600 });
    // Without these keys Claude Code uses the subscription it is signed in with, never the app's API key.
    const env = { ...process.env };
    for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "TREMPLIN_TOKEN", "RESUME_STUDIO_TOKEN", "CLAUDECODE"]) delete env[k];
    const child = spawn(claudePath(), ["-p", "--restricted", "--strict-mcp-config", "--no-session-persistence", "--model", process.env.ROADMAP_CLAUDE_MODEL || "sonnet", "--output-format", "json", ...args((f) => join(dir, f))],
      { cwd: dir, env, windowsHide: true, timeout: minutes * 60_000, signal });
    let out = "", complaint = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { complaint = (complaint + d).slice(-400); });
    child.stdin.on("error", () => {});
    child.stdin.end(prompt);
    child.on("error", () => over(new RoadmapError("Claude Code could not be started.")));
    child.on("close", (code) => {
      let answer: Said = {};
      try { const v = JSON.parse(out); answer = Array.isArray(v) ? v.at(-1) : v; } catch { /* no answer to read */ }
      if (code === 0 && !answer.is_error) return over(null, answer);
      const said = String(answer.result ?? "").slice(0, 200);
      over(new RoadmapError(stopped(said) ?? `Claude Code stopped before the end${code === null ? " (too long)" : ""}.`, { cause: `code ${code}: ${said || complaint.trim() || "it said nothing"}` }));
    });
  } catch (e) { over(e as Error); }
});
export const runClaude: Runner = async ({ prompt, tools, target, minutes = 15 }) => {
  const { ROADMAP_DATA, DATABASE_URL, ROADMAP_DB_PASSWORD, ROADMAP_DB_PORT } = process.env, pass = Object.fromEntries(Object.entries({ ROADMAP_DATA, DATABASE_URL, ROADMAP_DB_PASSWORD, ROADMAP_DB_PORT }).filter(([, v]) => v));
  const config = JSON.stringify({ mcpServers: { "ai-roadmap": { command: process.execPath, args: [join(ROOT, "src", "mcp.ts")], env: { ...pass, ROADMAP_TOOLS: tools.join(","), ROADMAP_TARGET: target } } } });
  await start({ files: { "mcp.json": config }, args: (at) => ["--mcp-config", at("mcp.json"), "--tools", "WebSearch,WebFetch", "--allowedTools", ["WebSearch", "WebFetch", ...tools.map((n) => `mcp__ai-roadmap__${n}`)].join(",")], prompt, minutes });
};
/** Claude Code reads the older dialect of JSON Schema, without the line that names it. */
const shapeOf = (schema: z.ZodType) => { const { $schema: _, ...shape } = z.toJSONSchema(schema, { io: "input", target: "draft-7" }); return shape; };
/** The same questions as with an API key, answered with the subscription. This run has no tool at all: it cannot search, read a file or change anything, so private text goes to Claude and nowhere else. */
export class ClaudeCode implements Model {
  readonly spent = 0;
  private go: typeof start;
  constructor(go = start) { this.go = go; }
  private ask({ system, user, history = [], effort, signal }: Ask, more: string[] = []) {
    const before = history.map((t) => `<${t.role}>\n${t.content}\n</${t.role}>`).join("\n");
    return this.go({ files: { "system.txt": system }, args: (at) => ["--system-prompt-file", at("system.txt"), "--tools", "", "--effort", effort, ...more], prompt: before ? `What was said before:\n${before}\n\n${user}` : user, minutes: 5, signal });
  }
  async text(ask: Ask, onText?: (piece: string) => void) { const text = String((await this.ask(ask)).result ?? ""); if (!text) throw new ModelError("other"); onText?.(text); return text; }
  async json<T>(ask: Ask, schema: z.ZodType<T>): Promise<T> {
    let note = "";
    for (let n = 0; n < 2; n++) {
      const said = await this.ask({ ...ask, user: ask.user + note }, ["--json-schema", JSON.stringify(shapeOf(schema))]), read = schema.safeParse(said.structured_output);
      if (read.success) return read.data;
      note = `\n\nA first answer broke these limits. Respect them exactly:\n${read.error.issues.slice(0, 8).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n")}`;
    }
    throw new ModelError("other");
  }
}
/** A laptop that sleeps still wakes this program for a moment, with the network off. A search started then only fails. */
export const internet = () => fetch("https://api.anthropic.com", { method: "HEAD", signal: AbortSignal.timeout(8000) }).then(() => true, () => false);
