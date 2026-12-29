// "Ask your map": a question in your own words, answered from your jobs, your projects and the counts of the maps.
import { h, prose } from "./dom.js";
import { busy, draft, input } from "./kit.js";

const IDEAS = ["What should I learn first, and why?", "Which of my jobs am I closest to?", "What do my offers ask for that I do not know?"];
export function askPage(app) {
  const d = draft(app, "ask", () => ({ text: "", talk: [] })), again = app.render;
  const send = async (text) => {
    const question = text.trim();
    if (!question || d.working) return;
    const turn = { question }, before = d.talk.filter((t) => t.answer).flatMap((t) => [{ role: "user", content: t.question }, { role: "assistant", content: t.answer }]).slice(-6);
    d.talk.push(turn); d.text = ""; d.working = "yes"; again(); document.getElementById("ask-end")?.scrollIntoView({ block: "end" });
    try { Object.assign(turn, await app.post("/api/question", { question, history: before })); } catch (e) { turn.error = e.message; }
    d.working = ""; again(); if (app.at.id === "ask") { document.getElementById(`turn-${d.talk.length - 1}`)?.scrollIntoView({ block: "start" }); document.getElementById("ask-map")?.focus({ preventScroll: true }); }
  };
  const open = (key) => { const [a, b, c] = key.split("/"); void app.go(a === "projects" ? { menu: "projects", id: b, tab: "", open: c } : { menu: "maps", map: a, open: b, tab: "" }); };
  const field = input(d, "text", { id: "ask-map", rows: 2, maxlength: 2000, "aria-label": "Your question", placeholder: "Ask about your jobs, your projects or the market" });
  field.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); void send(d.text); } });
  return [h("div.sheet.narrow.asking", {},
    d.talk.length ? h("div.turns", { "aria-live": "polite" }, d.talk.map((t, i) => h("section", { id: `turn-${i}` }, h("h2", {}, t.question),
      t.answer ? [h("div.answer", {}, prose(t.answer)), t.stations.length ? h("div.chips", {}, t.stations.map((s) => h("button.tag", { onclick: () => open(s.key) }, s.name))) : null] : t.error ? h("p.bad", { role: "alert" }, t.error) : busy(app.state.ai.ready ? "Reading your map…" : "Claude Code reads your map, with your subscription…"))))
      : h("div.ideas", { role: "group", "aria-label": "Examples" }, IDEAS.map((x) => h("button.tag", { type: "button", onclick: () => void send(x) }, x))),
    h("form.ask", { onsubmit: (e) => { e.preventDefault(); void send(d.text); } }, field, h("button", { type: "submit", disabled: !!d.working }, "Ask")),
    h("p.quiet", { id: "ask-end" }, "Claude answers from your marks, routes, projects, offers and sessions, and from the counts of the postings. It changes nothing. Your data goes to Claude, and nowhere else."),
    d.talk.length && !d.working ? h("button.plain", { onclick: () => { d.talk = []; again(); } }, "Start again") : null)];
}
