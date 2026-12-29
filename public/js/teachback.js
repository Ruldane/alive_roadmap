// "Explain it yourself": your words, then what holds and what is missing, point by point.
import { api, day, h } from "./dom.js";
import { alert, draft, input, slow, work } from "./kit.js";

const IS = { clear: "Clear", partly: "Half there", wrong: "Not right", missing: "Missing" };
let changed = 0;
/** Something was read elsewhere, by Claude Code for example: the open station looks again. */
export const readAgain = () => { changed++; };

/** `key` names the station: "ai/rag", or "projects/<project>/<station>". `known` is there when the person may still mark it. */
export function explainIt(app, key, name, known) {
  const d = draft(app, `explain ${key}`, () => ({ text: "", tries: [], seen: -1, open: false })), again = app.render;
  if (app.human() && d.seen !== changed) { d.seen = changed; void api(`/api/explanations?${new URLSearchParams({ profile: app.person, station: key })}`).then((list) => { if (list.length) { d.tries = list; again(); } }, () => {}); }
  const last = d.tries[0], before = d.tries[1], clear = (t) => t.points.filter((p) => p.is === "clear").length;
  const send = (e) => { e.preventDefault(); void work(d, "Reading your words…", again, async () => { const t = await app.post("/api/explanation", { station: key, text: d.text }); d.tries = [t, ...d.tries.filter((x) => x.id !== t.id)]; d.open = false; }); };
  if (!last || d.open || d.working) return h("section.explain", {}, h("h3", {}, "Explain it yourself"), h("p.quiet", {}, "Close the lesson, then write what you remember. You see which points hold and which are missing."),
    h("form", { onsubmit: send }, input(d, "text", { id: "explain-text", rows: 6, maxlength: 6000, "aria-label": `Explain ${name} in your own words`, placeholder: "As if you told a colleague who has never heard of it" }),
      h("div.two", {}, h("button.go", { type: "submit", disabled: !!d.working }, d.working || "Show me the gaps"), last && !d.working ? h("button.btn", { type: "button", onclick: () => { d.open = false; d.error = ""; again(); } }, "Cancel") : null), slow(app, d), alert(d.error)));
  const sum = clear(last), all = sum === last.points.length;
  return h("section.explain", {}, h("h3", {}, "Explain it yourself"),
    h("p.sum", {}, h("strong", {}, all ? "Every point is clear." : `${sum} of the ${last.points.length} points ${sum === 1 ? "is" : "are"} clear.`), before && clear(before) !== sum ? ` The time before: ${clear(before)}.` : ""),
    h("ol.held", {}, last.points.map((p) => h("li", { class: p.is }, h("b", {}, IS[p.is]), h("h4", {}, p.text), p.quote ? h("q", {}, p.quote) : null, h("p", {}, p.note)))),
    h("p", {}, h("strong", {}, all ? "To go further: " : "Next: "), last.next),
    h("div.two", {}, all && known ? h("button.go", { onclick: known }, "I know it") : null, h("button", { class: all && known ? "btn" : "go", id: "explain-again", onclick: () => { d.open = true; d.text = last.text; again(); document.getElementById("explain-text")?.focus(); } }, "Explain it again")),
    h("details.words", {}, h("summary", {}, `What you wrote on ${day(last.day)}`), h("p", {}, last.text)));
}
