// A project from a document: give it, look at what it demands, keep what counts, and Claude draws the map that respects all of it.
import { h, icon } from "./dom.js";
import { alert, draft, forget, input, slow, work } from "./kit.js";

const KIND = { result: "To deliver", limit: "To respect", date: "Date" }, MOST = 20;
const base64 = (file) => new Promise((done, failed) => { const r = new FileReader(); r.onload = () => done(String(r.result).split(",")[1] ?? ""); r.onerror = () => failed(new Error("This file could not be opened.")); r.readAsDataURL(file); });

export function documentPage(app, again) {
  const d = draft(app, "document", () => ({ text: "", read: null, kept: new Set(), own: "", weeks: "", hours: app.human().roadmaps[0]?.hoursPerWeek ?? 8 })), r = d.read, plain = () => void app.go({ id: "new", tab: "", open: "" });
  const read = (body, label) => void work(d, label, again, async () => { const x = await app.post("/api/document", body); d.read = x; d.kept = new Set(x.needs.map((_, i) => i)); d.weeks = x.weeks ?? ""; });
  const take = async (file) => {
    if (!file || d.working) return;
    if (file.size > 5_000_000) { d.error = "This file is over 5 MB. Paste the part that describes the project."; return again(); }
    try { read({ name: file.name, file: await base64(file) }, `Reading ${file.name}…`); } catch (e) { d.error = e.message; again(); }
  };
  if (!r) {
    const file = h("input.sr", { type: "file", id: "document-file", accept: ".pdf,.docx,.txt,.md", disabled: !!d.working, onchange: (e) => void take(e.target.files[0]) });
    const drop = h("label.drop", { for: "document-file", ondragover: (e) => { e.preventDefault(); drop.classList.add("over-it"); }, ondragleave: () => drop.classList.remove("over-it"), ondrop: (e) => { e.preventDefault(); drop.classList.remove("over-it"); void take(e.dataTransfer.files[0]); } },
      icon("file-text"), h("strong", {}, d.working || "Drop your document here, or choose a file"), h("span", {}, "PDF, Word, or text. 5 MB at most."));
    return [h("div.sheet.narrow.start", {}, file, drop, slow(app, d), alert(d.error),
      h("form", { onsubmit: (e) => { e.preventDefault(); read({ text: d.text }, "Reading your text…"); } }, h("label.idea", { for: "document-text" }, "Or paste its text", input(d, "text", { id: "document-text", rows: 7, maxlength: 60000 })), h("button.go", { type: "submit", disabled: !!d.working || d.text.trim().length < 200 }, "Read it")),
      h("p.quiet", {}, "Claude lists what the document demands, and you choose what counts. The text stays on this computer and with Claude: it is never put in a web search."), h("button.btn", { type: "button", onclick: plain }, "Start without a document"))];
  }
  const full = d.kept.size >= MOST, row = (n, i) => h("li", {}, h("label.want", {}, h("input", { type: "checkbox", checked: d.kept.has(i), disabled: full && !d.kept.has(i), onchange: (e) => { if (e.target.checked) d.kept.add(i); else d.kept.delete(i); again(); } }), h("span", {}, h("strong", {}, n.name), h("em", {}, n.quote ? KIND[n.kind] : "Added by you"), n.quote ? h("q", {}, n.quote) : null)));
  const addOwn = () => { const name = d.own.trim(); if (!name) return; r.needs.push({ name, kind: "limit" }); if (!full) d.kept.add(r.needs.length - 1); d.own = ""; again(); };
  const own = input(d, "own", { id: "own-need", maxlength: 90, placeholder: "Something the document forgot" });
  own.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addOwn(); } });
  return [h("form.sheet.narrow.start", { onsubmit: (e) => { e.preventDefault(); void work(d, "Starting…", again, async () => {
    const { id } = await app.post("/api/project/from-document", { title: r.title, brief: r.brief, text: r.text, needs: r.needs.filter((_, i) => d.kept.has(i)), hoursPerWeek: d.hours, ...(d.weeks ? { weeks: d.weeks } : {}) });
    await app.loadProjects(); forget(app, "document");
    await app.go({ menu: "projects", id, tab: "", open: "" });
  }); } },
    h("h2.big", {}, r.title), h("p.lead", {}, r.brief), r.cut ? h("p.warn", {}, "The document is very long. Only its first 60,000 characters were read.") : null,
    h("section", {}, h("h2", {}, "What it demands"), h("ul.picks", {}, r.needs.map(row)), h("div.own", {}, own, h("button.btn", { type: "button", onclick: addOwn }, icon("plus"), "Add"))),
    h("p.quiet", { role: "status" }, `${d.kept.size} kept, ${MOST} at most. The map will have a station for each of them.`),
    h("div.line", {}, h("label.short", { for: "document-hours" }, "Hours a week", input(d, "hours", { id: "document-hours", type: "number", min: 1, max: 80, required: true })), h("label.short", { for: "document-weeks" }, "Weeks you have (optional)", input(d, "weeks", { id: "document-weeks", type: "number", min: 1, max: 104 }))),
    h("div.two", {}, h("button.go.large", { type: "submit", disabled: !!d.working || !d.kept.size }, d.working || "Make the project"), h("button.btn", { type: "button", onclick: () => { d.read = null; d.error = ""; again(); } }, "Another document")), alert(d.error),
    h("p.quiet", {}, "Claude draws the map in five to ten minutes. You can do something else meanwhile."))];
}
