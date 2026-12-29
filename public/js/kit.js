// Pieces that several panels share.
import { copy, h } from "./dom.js";

export const busy = (text, props) => h("p.busy", { role: "status", ...props }, h("i", { "aria-hidden": "true" }), text);
export const noKey = () => h("p.nokey", {}, "The AI features need an Anthropic API key. Put it in the ", h("code", {}, ".env"), " file of the project, then start the app again. The key stays on this computer.");
export const chip = (app, id) => { const s = app.skill(id); return s && h("button.chip", { class: `chip ${app.status(id)}`, style: { "--c": app.line(s.line).color }, onclick: () => app.open("skill", id) }, h("i", { "aria-hidden": "true" }), s.name); };
export const alert = (text) => (text ? h("p.bad", { role: "alert" }, text) : null);

/** Without a key the subscription answers, all at once and a little later. */
export const slow = (app, d) => (d.working && !app.state.ai.ready ? h("p.quiet", {}, "Claude Code answers with your subscription. It takes up to a minute.") : null);
/** "A, B and 3 more": a long list stays one line. */
export const names = (list, and = "and") => (list.length > 4 ? `${list.slice(0, 3).join(", ")} ${and} ${list.length - 3} more` : list.length > 1 ? `${list.slice(0, -1).join(", ")} ${and} ${list.at(-1)}` : list[0] ?? "");

/** What is being typed or awaited, kept per person and per map: a redraw or a change of profile never mixes two of them. */
const drafts = new Map();
export function draft(app, name, start = () => ({})) {
  const key = `${app.map}|${app.person}|${name}`;
  if (!drafts.has(key)) drafts.set(key, { working: "", error: "", ...start() });
  return drafts.get(key);
}
export const forget = (app, name) => drafts.delete(`${app.map}|${app.person}|${name}`);
/** Runs something slow for a panel, showing that it works and what went wrong. */
export async function work(d, label, again, run) {
  if (d.working) return;
  d.working = label; d.error = ""; again();
  try { await run(); } catch (e) { d.error = e.message; }
  d.working = ""; again();
}
export const input = (d, name, props = {}) => { const el = h(props.rows ? "textarea" : "input", { ...props, oninput: (e) => { d[name] = props.type === "number" ? Number(e.target.value) : e.target.value; } }); el.value = d[name] ?? ""; return el; };

/** Without a token for the other app, Claude Code or Codex can do the same work: it is connected to both. */
export const askAssistant = (app, text) => h("button.plain", { type: "button", onclick: () => copy(`${text} Use the ai-roadmap tools, with map "${app.map}"${app.person ? ` and profile "${app.human()?.name}"` : ""}.`, "Copied. Paste it into Claude Code or Codex.") }, "Copy a request for Claude Code or Codex");
