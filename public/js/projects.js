// A project: any subject, in the person's own words. Claude draws its map; the person changes it and adds their own links.
import { api, day, h, icon, link, toast } from "./dom.js";
import { documentPage } from "./document.js";
import { alert, busy, draft, forget, input, names, work } from "./kit.js";
import { journey } from "./mine.js";
import { heading, lessonParts, markButtons } from "./skill.js";
import { explainIt } from "./teachback.js";

const TYPE = { article: "Article", video: "Video", course: "Course", docs: "Docs" }, IDEAS = ["Cook simple French dishes at home", "Put a small web application online with Kubernetes", "Set up a customer database for a company, and document it"];
export const isEmpty = (p) => !p.stations.length;

/** From here a project starts: `ref` names an offer, fresh or kept. */
export const projectOf = (app, ref) => app.projects.find((p) => p.offer?.ref === ref);
export const fromOffer = (app, ref) => { const p = projectOf(app, ref); return h("button.btn", { "data-offer": ref, onclick: () => void app.go(p ? { menu: "projects", id: p.id, tab: "" } : { menu: "projects", id: "new", tab: "", open: ref }) }, icon("compass-tool"), p ? "Open its project" : "Make a project from it"); };
const MOST = 5;
function offerPage(app, again) {
  const ref = app.at.open, d = draft(app, `from ${ref}`, () => ({ offer: null, asks: new Set(), weeks: 3, hours: app.human().roadmaps[0]?.hoursPerWeek ?? 8, idea: "" })), o = d.offer, plain = () => void app.go({ id: "new", tab: "", open: "" });
  if (!o && !d.asked) { d.asked = true; void api(`/api/offer/asks?${new URLSearchParams({ profile: app.person, offer: ref })}`).then((x) => { d.offer = x; d.asks = new Set(x.asks.filter((a) => !a.known && a.need !== "plus").slice(0, 3).map((a) => a.id)); }, (e) => { d.error = e.message; }).then(again); }
  if (!o) return [h("div.blank", {}, d.error ? [h("h2", {}, "This offer cannot be read"), h("p", {}, d.error), h("button.btn", { onclick: plain }, "Start another project")] : busy("Reading the offer…"))];
  const at = o.company ? `${o.title} at ${o.company}` : o.title, lack = o.asks.filter((a) => !a.known), have = o.asks.filter((a) => a.known), full = d.asks.size >= MOST;
  const pick = (a) => h("li", {}, h("label.want", {}, h("input", { type: "checkbox", checked: d.asks.has(a.id), disabled: full && !d.asks.has(a.id), onchange: (e) => { if (e.target.checked) d.asks.add(a.id); else d.asks.delete(a.id); again(); } }), h("span", {}, h("strong", {}, a.name), a.need === "plus" ? h("em", {}, "a plus") : null, a.quote ? h("q", {}, a.quote) : null)));
  return [h("form.sheet.narrow.start", { onsubmit: (e) => { e.preventDefault(); void work(d, "Starting…", again, async () => {
    const { id } = await app.post("/api/project/from-offer", { offer: ref, asks: [...d.asks], weeks: d.weeks, hoursPerWeek: d.hours, idea: d.idea });
    await app.loadProjects(); forget(app, `from ${ref}`);
    await app.go({ menu: "projects", id, tab: "" });
  }); } },
    h("p.lead", {}, "One small thing to build, that shows ", o.company ? h("strong", {}, o.company) : "this company", " what you cannot show yet."), h("p.quiet", {}, o.url ? link(o.url, {}, at) : at),
    o.asks.length ? null : h("p.warn", {}, "No skill of the maps was found in this offer. Start a project in your own words instead."),
    lack.length ? h("section", {}, h("h2", {}, "It asks for, and you have not marked as known"), h("ul.picks", {}, lack.map(pick))) : o.asks.length ? h("p", {}, h("strong", {}, "You know everything it asks for on this map."), " A project can still show it.") : null,
    have.length ? h("section", {}, h("h2", {}, "You know these. Add one if you want to show it"), h("ul.picks", {}, have.map(pick))) : null,
    o.asks.length ? [h("p.quiet", { role: "status" }, full ? `${MOST} is the most: a small project shows a few things well.` : `${d.asks.size} chosen, ${MOST} at most. Two or three is best.`),
      h("div.line", {}, h("label.short", { for: "offer-weeks" }, "Weeks you have", input(d, "weeks", { id: "offer-weeks", type: "number", min: 1, max: 12, required: true })), h("label.short", { for: "offer-hours" }, "Hours a week", input(d, "hours", { id: "offer-hours", type: "number", min: 1, max: 80, required: true }))),
      h("label.idea", { for: "offer-idea" }, "What would you like to build? (optional)", input(d, "idea", { id: "offer-idea", rows: 3, maxlength: 1000 })),
      h("button.go.large", { type: "submit", disabled: !!d.working || !d.asks.size }, d.working || "Make the project")] : null, alert(d.error),
    o.asks.length ? h("p.quiet", {}, "Claude reads the offer and draws the project in five to ten minutes. You can do something else meanwhile. It never says more than what you really build.") : h("button.btn", { type: "button", onclick: plain }, "Start a project"))];
}
/** What the project was made from asks for, and where the map answers it. */
export function originPage(app) {
  const p = app.project(), o = p.offer, from = o ?? p.document, scene = app.scene(), done = (s) => ["known", "proven"].includes(s.status), by = (a) => p.stations.filter((s) => s.proves?.includes(a.id)), ready = from.asks.filter((a) => by(a).some(done)).length, all = from.asks.length;
  return [h("div.sheet.narrow", {}, h("h2.big", {}, from.title), o ? h("p", {}, [o.company, `${o.weeks} ${o.weeks === 1 ? "week" : "weeks"} to finish`].filter(Boolean).join(", "), ". ", o.url ? link(o.url, {}, "Open the offer") : null) : p.document.weeks ? h("p", {}, `${p.document.weeks} ${p.document.weeks === 1 ? "week" : "weeks"} to finish.`) : null,
    h("p.sum", {}, h("strong", {}, o ? (ready === all ? "You can show everything you chose." : `You can show ${ready} of the ${all} things you chose.`) : ready === all ? "Everything it demands is done." : `${ready} of its ${all} demands ${ready === 1 ? "is" : "are"} done.`), o ? " One counts when you mark a station that builds it as known." : " One counts when you mark a station that answers it as known."),
    h("ul.shows", {}, from.asks.map((a) => { const list = by(a); return h("li", { class: list.some(done) ? "yes" : "" }, h("h3", {}, a.name), a.quote ? h("q", {}, a.quote) : null, h("div.chips", {}, list.length ? list.map((s) => h("button.chip", { class: `chip ${s.status}`, style: { "--c": app.line(s.line, scene).color }, onclick: () => app.open("station", s.id) }, h("i", { "aria-hidden": "true" }), s.name)) : h("span.quiet", {}, o ? "No station shows it any more." : "No station answers it any more."))); })),
    o?.left.length ? h("p.quiet", {}, `It also asks for ${names(o.left)}. This project does not show ${o.left.length === 1 ? "it" : "them"}.`) : null)];
}

export function newPage(app, again) {
  if (app.at.open && app.human()) return app.at.open === "document" ? documentPage(app, again) : offerPage(app, again);
  const me = app.human(), d = draft(app, "project", () => ({ description: "", hours: 8, person: "" }));
  if (app.state.database) return [h("p.warn", {}, app.state.database)];
  return [h("form.sheet.narrow.start", { onsubmit: (e) => { e.preventDefault(); void work(d, "Starting…", again, async () => {
    const { profile, id } = await app.post("/api/project/new", { description: d.description, hoursPerWeek: d.hours, ...(me ? {} : { person: d.person }) });
    forget(app, "project");
    if (!me) { await app.load(); await app.setPerson(profile); } else await app.loadProjects();
    await app.go({ menu: "projects", id, tab: "" });
  }); } },
    h("label", { for: "project-text" }, "What do you want to learn or build?", input(d, "description", { id: "project-text", rows: 6, minlength: 15, maxlength: 4000, required: true })),
    h("div.ideas", { role: "group", "aria-label": "Examples" }, IDEAS.map((x) => h("button.tag", { type: "button", onclick: () => { d.description = x; again(); document.getElementById("project-text")?.focus(); } }, x))),
    h("div.line", {}, me ? null : h("label", { for: "project-person" }, "Your name", input(d, "person", { id: "project-person", maxlength: 40, required: true, autocomplete: "off" })), h("label.short", { for: "project-hours" }, "Hours a week", input(d, "hours", { id: "project-hours", type: "number", min: 1, max: 80, required: true }))),
    h("div.two", {}, h("button.go.large", { type: "submit", disabled: !!d.working }, d.working || "Make my roadmap"), me ? h("button.btn", { type: "button", id: "from-document", onclick: () => void app.go({ id: "new", tab: "", open: "document" }) }, icon("file-text"), "Start from a document") : null), alert(d.error),
    h("p.quiet", {}, `Claude draws a map for it, with a short lesson and two or three sources for each station. ${app.state.ai.ready ? "" : "Claude Code does it with your subscription. "}It takes five to ten minutes, and you can do something else meanwhile. Your text stays on this computer and with Claude: it is never put in a web search.`))];
}
/** Before there is a map: what Claude is doing, or why it stopped. */
export function waitingPage(app) {
  const p = app.project();
  return [h("div.blank", {}, p.work ? [h("h2", {}, "Claude is drawing the map"), busy("It reads your text, looks at the field maps, then puts the stations in order. The map comes here in about two minutes, then its sources."), h("div.ghost", { "aria-hidden": "true" }, h("i"), h("i"), h("i"))]
    : [h("h2", {}, "The map is not there yet"), h("p", {}, p.problem ?? "Nothing has been drawn for this project."), h("button.go", { onclick: () => void rebuild(app, p) }, p.problem ? "Try again" : "Draw the map")], h("p.said", {}, p.description))];
}
const rebuild = async (app, p, station) => { try { await app.post("/api/project/build", { id: p.id, ...(station ? { station } : {}) }); await app.loadProjects(); return true; } catch (e) { toast(e.message, true); } };
/** Runs an action on the project, then reads it again. */
const act = async (app, path, body, said) => { try { const r = await app.post(path, { id: app.at.id, ...body }); await app.loadProjects(); if (said) toast(said); return r ?? true; } catch (e) { toast(e.message, true); return null; } };

export function stationsPage(app) {
  const p = app.project(), scene = app.scene();
  return [h("div.sheet.narrow", {}, p.problem ? h("p.warn", {}, p.problem) : null, h("p.lead", {}, p.summary),
    journey(app, p.stations.map((s) => { const n = s.links.length + s.sources.length; return { ...s, line: app.line(s.line, scene), note: n ? `${n} ${n === 1 ? "source" : "sources"}` : "No source yet" }; }), p.hoursPerWeek, (id) => app.open("station", id)), h("p.quiet", {}, "Hours are Claude's estimate."))];
}

// One station ---------------------------------------------------------------------------------------------------------
export function stationPanel(app, again) {
  const p = app.project(), s = p?.stations.find((x) => x.id === app.at.open);
  if (!s) return [];
  const scene = app.scene(), l = app.line(s.line, scene), at = p.stations.indexOf(s), d = draft(app, `station ${p.id} ${s.id}`, () => ({ url: "", note: "", adding: false, sure: false })), { lesson } = s, [map, skill] = s.from?.split("/") ?? [];
  const near = (ids, title) => (ids.length ? h("section", {}, h("h3", {}, title), h("div.chips", {}, ids.map((id) => p.stations.find((x) => x.id === id)).filter(Boolean).map((x) => h("button.chip", { class: `chip ${x.status}`, style: { "--c": app.line(x.line, scene).color }, onclick: () => app.open("station", x.id) }, h("i", { "aria-hidden": "true" }), x.name)))) : null);
  const mark = async (status) => { const was = s.status; s.status = status; again(); try { await app.post("/api/project/status", { id: p.id, station: s.id, status }); if (map === app.map) await app.load(); } catch (e) { s.status = was; toast(e.message, true); again(); } };
  const shut = () => { d.adding = false; d.url = d.note = d.error = ""; again(); };
  return [
    heading(l, s.name, lesson.summary, `Stop ${at + 1} of ${p.stations.length}, ${s.hours} hours`),
    s.status === "proven" ? h("p.gold", {}, h("i", { "aria-hidden": "true" }), h("span", {}, h("strong", {}, "Proven. "), `On the ${s.field} map.`)) : markButtons(s.status, mark),
    h("section", {}, h("h3", {}, "In this project"), h("p", {}, s.why), s.proves?.length && p.offer ? h("p.quiet", {}, `It shows ${names(p.offer.asks.filter((a) => s.proves.includes(a.id)).map((a) => a.name))} to ${p.offer.company || "the company"}.`) : s.proves?.length && p.document ? h("p.quiet", {}, `It answers: ${names(p.document.asks.filter((a) => s.proves.includes(a.id)).map((a) => a.name))}.`) : null),
    h("section", {}, h("h3", {}, "What it is"), h("p", {}, lesson.what)),
    h("section", {}, h("h3", {}, "What to learn"), h("ol.track", { style: { "--c": l.color, "--on": l.ink } }, lesson.learn.map((x) => h("li", {}, h("strong", {}, x))))),
    h("section", {}, h("h3", {}, "Sources"),
      s.links.length || s.sources.length ? h("ul.sources", {}, s.links.map((x) => source(app, p, s, x)), s.sources.map((x) => source(app, p, s, x))) : h("p.quiet", {}, p.work ? "Claude Code is looking for them." : "No source yet. Add a page you trust, or let Claude look."),
      d.adding ? h("form.fields.flush.adding", { onsubmit: (e) => { e.preventDefault(); void work(d, "Opening the page…", again, async () => { await app.post("/api/project/link", { id: p.id, station: s.id, url: d.url, note: d.note }); d.adding = false; d.url = d.note = ""; await app.loadProjects(); toast("Your link is added."); }); } },
        h("label.wide", { for: "link-url" }, "Address of the page", input(d, "url", { id: "link-url", type: "url", required: true, placeholder: "https://" })), h("label.wide", { for: "link-note" }, "What it gives (optional)", input(d, "note", { id: "link-note", maxlength: 200 })),
        h("div.wide.two", {}, h("button.go", { type: "submit", disabled: !!d.working }, d.working || "Add it"), h("button.btn", { type: "button", onclick: shut }, "Cancel")), alert(d.error))
        : h("div.two", {}, h("button.btn", { id: "add-link", onclick: () => { d.adding = true; again(); document.getElementById("link-url")?.focus(); } }, icon("plus"), "Add a link"), p.work ? null : h("button.btn", { id: "find-more", onclick: async () => { if (await rebuild(app, p, s.id)) toast("Claude is looking for more sources."); } }, icon("magnifying-glass"), "Find more"))),
    ...lessonParts(lesson),
    explainIt(app, `projects/${p.id}/${s.id}`, s.name, ["known", "proven"].includes(s.status) ? null : () => mark("known")),
    s.from ? h("section", {}, h("h3", {}, `Also on the ${s.field} map`), h("p", {}, "The same skill, with a source for every point, the teacher and the proof. What you mark in one place counts in the other."), h("button.btn", { onclick: () => void app.go({ menu: "maps", map, open: skill, tab: "" }) }, "Open it there")) : null,
    near(s.needs, "Learn first"), near(p.stations.filter((x) => x.needs.includes(s.id)).map((x) => x.id), "Leads to"),
    h("section", {}, d.sure ? h("div.two", {}, h("button.go.danger", { onclick: async () => { if (await act(app, "/api/project/station/remove", { station: s.id }, `${s.name} is removed.`)) app.close(); } }, "Remove this station"), h("button.btn", { onclick: () => { d.sure = false; again(); } }, "Keep it")) : h("button.btn", { onclick: () => { d.sure = true; again(); } }, icon("trash"), "Remove this station…")),
  ].filter(Boolean);
}
function source(app, p, s, x) {
  const own = "from" in x;
  return h("li", {}, link(x.url, {}, x.title), h("p", {}, [TYPE[x.type], x.by, x.date ? day(x.date) : ""].filter(Boolean).join(", ")), x.note ? h("p.note", {}, x.note) : null, x.unread ? h("p.note", {}, `The app could not read this page: ${x.unread}`) : null,
    h("p.tagged", {}, h("b", { class: own && x.from === "you" ? "you" : "" }, own ? (x.from === "you" ? "Added by you" : "Found by Claude") : `From the ${s.field} map`), own ? h("button.plain", { "aria-label": `Remove ${x.title}`, onclick: () => void act(app, "/api/project/unlink", { station: s.id, url: x.url }, "The link is removed.") }, "Remove") : null));
}

// The project itself --------------------------------------------------------------------------------------------------
export function editPanel(app, again) {
  const p = app.project();
  if (!p) return [];
  const d = draft(app, `edit ${p.id}`, () => ({ name: p.name, description: p.description, hours: p.hoursPerWeek, again: false, sure: false }));
  return [
    h("header.tool", {}, h("h2", {}, "The project"), h("p", {}, `Started on ${day(p.created)}. Private: it stays with ${app.human().name}'s profile.`)),
    h("form.fields", { onsubmit: (e) => { e.preventDefault(); void work(d, "Saving…", again, async () => { await app.post("/api/project/edit", { id: p.id, changes: { name: d.name, description: d.description, hoursPerWeek: d.hours } }); await app.loadProjects(); toast("Saved."); }); } },
      h("label", { for: "edit-name" }, "Name", input(d, "name", { id: "edit-name", maxlength: 60, required: true })), h("label.short", { for: "edit-hours" }, "Hours a week", input(d, "hours", { id: "edit-hours", type: "number", min: 1, max: 80, required: true })),
      h("label.wide", { for: "edit-text" }, "What it is about", input(d, "description", { id: "edit-text", rows: 7, minlength: 15, maxlength: 4000, required: true })), h("button.go", { type: "submit", disabled: !!d.working }, d.working || "Save"), alert(d.error)),
    h("section", {}, h("h3", {}, "Draw the map again"), h("p", {}, "Claude makes a new map from the text above. What you know and your links stay with the stations that keep their name."), p.work ? busy("Claude is working on it.") : d.again ? h("div.two", {}, h("button.go", { onclick: async () => { d.again = false; if (await rebuild(app, p)) { app.close(); toast("Claude is drawing the map again."); } } }, "Draw it again"), h("button.btn", { onclick: () => { d.again = false; again(); } }, "Keep this one")) : h("button.btn", { onclick: () => { d.again = true; again(); } }, icon("arrows-clockwise"), "Draw it again…")),
    h("section", {}, h("h3", {}, "Delete the project"), h("p", {}, "Its map, its sources and its articles go away. This cannot be undone."), d.sure ? h("div.two", {}, h("button.go.danger", { onclick: async () => { if (await act(app, "/api/project/delete", {}, "The project is deleted.")) { forget(app, `edit ${p.id}`); app.close(); } } }, "Delete it"), h("button.btn", { onclick: () => { d.sure = false; again(); } }, "Keep it")) : h("button.btn", { onclick: () => { d.sure = true; again(); } }, icon("trash"), "Delete…")),
  ];
}
