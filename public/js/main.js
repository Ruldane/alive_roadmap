// The page: which map and which person are on screen, and what the parts share. Each panel lives in its own file.
import { $, $$, api, count, h, toast } from "./dom.js";
import { drawArticles, loadArticles, unread } from "./articles.js";
import { drawLines } from "./lines.js";
import * as map from "./map.js";
import { drawMenus } from "./menus.js";
import { jobPanel, newProject, offersPanel, profilePanel, projectPanel, routePanel, startPanel } from "./mine.js";
import { colorOf, inkOn } from "./net.js";
import { skillPanel } from "./skill.js";
import { postingPanel, weekPanel } from "./week.js";

const keep = (box) => ({ get: (k) => { try { return box().getItem(`roadmap.${k}`); } catch { return null; } }, set: (k, v) => { try { box().setItem(`roadmap.${k}`, v); } catch { /* private window */ } } });
/** The map, the person and their roadmap last as long as the tab: a new visit always opens on the general map. */
const visit = keep(() => sessionStorage), always = keep(() => localStorage);
const phone = matchMedia("(max-width: 760px)");
/** A skill counts as part of a job when at least this share of its postings ask for it. */
const PART_OF_JOB = 0.12;

const app = {
  state: null, map: visit.get("map") ?? "ai", person: visit.get("person") ?? "", road: visit.get("road") ?? "", filter: "", goal: "", hideRead: always.get("hideRead") === "1",
  view: always.get("view") ?? (innerWidth < 1000 ? "lines" : "map"), panel: null, selected: null, onlyLine: null, posting: null, offer: null,
  // Who is looking. Nothing personal exists on the general map.
  profile: () => (app.person ? app.state.profiles.find((p) => p.id === app.person) : undefined),
  human: () => app.state.people.find((p) => p.id === app.person),
  mark: (id) => app.profile()?.status[id],
  status: (id) => app.mark(id)?.is ?? "unmarked",
  has: (id) => ["known", "proven"].includes(app.status(id)),
  // What is on the map
  skill: (id) => app.state.skills.find((s) => s.id === id),
  line: (id) => { const i = app.state.lines.findIndex((l) => l.id === id), color = colorOf(id, i, app.state.map.id); return { ...app.state.lines[i], number: i + 1, color, ink: inkOn(color) }; },
  project: () => app.profile()?.projects.find((x) => `project:${x.id}` === app.road),
  aim: () => app.profile()?.jobs.find((x) => `job:${x.id}` === app.road),
  /** The job that filters the numbers: the one chosen on the general map, or the one of the person's roadmap on show. */
  job: () => (app.person ? app.aim()?.id ?? "" : app.filter),
  role: () => (app.person ? app.aim() : app.state.roles.find((r) => r.id === app.filter)),
  share: (s) => (app.aim()?.shares ? app.aim().shares[s.id] ?? 0 : app.job() ? s.demand?.byRole?.[app.job()] ?? 0 : s.demand?.overall ?? null),
  trend: (s) => (app.job() ? s.trend?.byRole?.[app.job()] : s.trend?.overall) ?? null,
  route: () => (app.road === "offers" ? app.profile()?.offersRoute : app.aim() ? app.aim().route : app.project()) ?? null,
  /** Where a person's map opens: their first job, else their first project, else every skill. */
  firstRoad: () => { const p = app.profile(); return p?.jobs.length ? `job:${p.jobs[0].id}` : p?.projects.length ? `project:${p.projects[0].id}` : "all"; },
  reading: () => (app.panel === "posting" ? app.posting : app.panel === "offers" ? app.profile()?.offers.find((o) => o.id === app.offer) : null) ?? null,
  lit() {
    const r = app.reading(), route = app.route();
    if (r) return new Set(r.skills.map((s) => s.id));
    if (app.project() || (app.road === "offers" && route)) return new Set(route.stops.map((s) => s.skill));
    if (!app.job()) return null;
    return new Set([...app.state.skills.filter((s) => app.share(s) >= PART_OF_JOB).map((s) => s.id), ...(route?.stops.map((s) => s.skill) ?? [])]);
  },
  stops: () => (app.reading() ? [] : app.route()?.stops.map((s) => s.skill) ?? []),
  open, close, go, setRoad, setStatus, load, render, redraw,
  post: (path, body = {}, signal) => api(path, { map: app.map, ...(app.person ? { profile: app.person } : {}), ...body }, signal),
  /** Runs an action, then shows the new state. True when it worked. */
  async act(path, body, said) { try { const r = await app.post(path, body); await load(); if (said) toast(typeof said === "function" ? said(r) : said); return r ?? true; } catch (e) { toast(e.message, true); return null; } },
  refreshArticles: () => loadArticles(app).then(() => { badge(); if (app.view === "articles") drawArticles($("#articles"), app); }).catch(() => {}),
  always, visit,
};

let asked = 0;
async function load() {
  const turn = ++asked, before = app.state, fresh = await api(`/api/state?map=${encodeURIComponent(app.map)}`);
  if (turn !== asked) return; // a newer question is on its way
  // The pages are read from the disk, so after an update they are newer than a server that was left running.
  if (!fresh.map || !fresh.people) throw new Error("The app was updated while it was running. Stop it with Ctrl+C in its terminal, then run npm start again.");
  app.state = fresh;
  if (app.person && !fresh.database && !app.human()) { app.person = ""; visit.set("person", ""); if (before) toast("This profile was deleted."); }
  if (app.filter && !fresh.roles.some((r) => r.id === app.filter)) app.filter = "";
  if (app.profile() && app.road !== "all" && !(app.road === "offers" && app.profile().offersRoute) && !app.aim() && !app.project()) { app.road = app.firstRoad(); visit.set("road", app.road); }
  if (app.selected && !app.skill(app.selected)) close();
  const shape = (s) => JSON.stringify([s.map.id, s.lines, s.skills.map((x) => [x.id, x.name, x.line, x.prereqs])]), redrawn = !before || shape(before) !== shape(fresh);
  if (redrawn) map.draw(fresh);
  render();
  if (before && redrawn && before.map.id === fresh.map.id) {
    const old = new Set(before.skills.map((s) => s.id)), added = fresh.skills.filter((s) => !old.has(s.id));
    if (added.length) { map.flash(added.map((s) => s.id)); toast(added.length === 1 ? `New station: ${added[0].name}` : `${added.length} new stations on the map`); }
  }
}

const paint = () => map.paint(app.state, { lit: app.lit(), share: app.share, selected: app.selected, route: app.stops(), onlyLine: app.view === "map" ? app.onlyLine : null, status: app.status, has: app.has, trend: app.trend, personal: !!app.person });
function render() {
  const { state } = app;
  document.title = `${app.human()?.name ? `${app.human().name}, ` : ""}${state.map.name} Skills Map 2026`;
  document.body.classList.toggle("personal", !!app.person);
  $("#field-name").textContent = state.map.name;
  $("#who-name").textContent = app.human()?.name ?? "General map";
  drawMenus(app); picker(); tools(); badge(); legend(); keys(); paint(); showView();
  drawLines($("#lines"), app);
  if (app.view === "articles") drawArticles($("#articles"), app);
  if (app.panel) panel(true);
}
/** General map: a filter by job. A person: their roadmaps on this map. */
function picker() {
  const job = $("#job"), { roles } = app.state, p = app.profile();
  if (!app.person) { job.replaceChildren(h("option", { value: "" }, `Any ${app.state.map.name} job`), ...roles.map((r) => h("option", { value: r.id, title: r.also }, r.name))); job.value = app.filter; }
  else {
    job.replaceChildren(...(p ? [
      p.jobs.length ? h("optgroup", { label: "Jobs" }, p.jobs.map((x) => h("option", { value: `job:${x.id}` }, x.name)), p.offersRoute ? h("option", { value: "offers" }, "My open offers") : null) : null,
      p.projects.length ? h("optgroup", { label: "Projects" }, p.projects.map((x) => h("option", { value: `project:${x.id}` }, x.name))) : null,
      h("option", { value: "all" }, "Every skill"), h("option", { value: "add" }, "+ Add a job"), h("option", { value: "new" }, "+ New project"),
    ].filter(Boolean) : [h("option", { value: "" }, "No roadmap here yet")]));
    job.value = p ? app.road : "";
  }
  job.disabled = !!app.person && !p;
}
function tools() {
  const { state } = app, p = app.profile(), waiting = p?.waiting.length ?? 0;
  const list = app.person ? (p ? [["route", "Roadmap"], ["offers", "Offers"], ["profile", "Profile", waiting || ""]] : []) : [["week", "This week", state.proposals.length || (state.stale ? "!" : "")], ["posting", "Read a posting"]];
  $("#tools").replaceChildren(...list.map(([id, label, note]) => h("button", { "data-open": id, "aria-expanded": String(app.panel === id || (id === "route" && ["project", "job"].includes(app.panel))), onclick: () => (app.panel === id ? close() : open(id)) }, label, note ? h("i", {}, note) : null)));
}
function badge() { const n = app.person ? unread(app) : 0; $("#unread").hidden = !n; $("#unread").textContent = n; }

function legend() {
  const { state } = app, role = app.role(), lit = app.lit(), scope = lit ? state.skills.filter((s) => lit.has(s.id)) : state.skills, known = scope.filter((s) => app.has(s.id)).length, moved = state.skills.some((s) => app.trend(s)?.moved);
  const what = app.project() ? `this project needs` : role ? "this job asks for" : "";
  $("#legend").replaceChildren(
    h("strong", {}, app.person ? `You know ${known} of ${what ? "the " : ""}${scope.length} skills ${what}` : role ? `${scope.length} skills ${role.name} jobs ask for` : `${scope.length} skills ${state.map.name} jobs ask for`),
    h("span", {}, state.postings.count ? `Bigger station, asked for more often. Counted in ${count(role ? role.postings : state.postings.count)} ${role ? `${role.name} ` : ""}postings.` : "No postings counted yet. Open This week to read them."),
    app.person ? h("span.marks", {}, h("i.proven"), "Proven", h("i.known"), "Known", h("i.learning"), "To learn") : moved ? h("span.marks", {}, h("b.up", {}, "↑"), "More asked", h("b.down", {}, "↓"), "Less asked") : "");
}
function keys() {
  const { state } = app;
  $("#keys").replaceChildren(...state.lines.map((l) => {
    const { number, color, ink } = app.line(l.id), all = state.skills.filter((s) => s.line === l.id), known = all.filter((s) => app.has(s.id)).length;
    return h("button.key", { title: l.about, "aria-pressed": app.view === "map" ? String(app.onlyLine === l.id) : null, style: { "--c": color, "--on": ink }, onclick: () => pickLine(l.id) }, h("b", {}, number), h("span", {}, l.name),
      app.person ? h("em", { "aria-label": `${known} of ${all.length} known` }, `${known}/${all.length}`) : h("em", {}, `${all.length} skills`));
  }));
}
function pickLine(id) {
  if (app.view === "articles") { setView("map"); app.onlyLine = null; }
  if (app.view === "lines") return document.getElementById(`line-${id}`)?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  app.onlyLine = app.onlyLine === id ? null : id;
  keys(); paint();
}
function showView() {
  document.body.dataset.view = app.view;
  for (const v of ["map", "lines", "articles"]) $(`#${v}`).hidden = app.view !== v;
  for (const b of $$("[data-view]", $(".views"))) b.setAttribute("aria-pressed", String(b.dataset.view === app.view));
}
function setView(v) { app.view = v; always.set("view", v); if (phone.matches) close(); render(); if (v === "map") map.fit(0); if (v === "articles") void app.refreshArticles(); }

/** Changes the map, the person, or both. The address loses its station: it may not exist there. */
async function go({ map: to = app.map, person = app.person, road = "" }) {
  const other = to !== app.map;
  close();
  Object.assign(app, { map: to, person, road, onlyLine: null, posting: null, offer: null, goal: "", ...(other ? { filter: "" } : {}) });
  for (const k of ["map", "person"]) visit.set(k, app[k]);
  try { await load(); } catch (e) { toast(e.message, true); return; }
  if (other && app.view === "map") { map.fit(0); map.reveal(); }
  void app.refreshArticles();
  if (app.person && !app.profile() && !app.state.database) open("start");
}
function setRoad(road) { app.road = road; app.goal = ""; visit.set("road", road); render(); void app.refreshArticles(); }

async function setStatus(id, status) {
  const p = app.profile();
  if (!p) return;
  const was = p.status[id];
  if (status === "unmarked") delete p.status[id]; else p.status[id] = { is: status, on: "", from: "you" };
  render();
  try { await app.post("/api/status", { id, status }); } catch (e) { if (was) p.status[id] = was; else delete p.status[id]; render(); toast(e.message, true); }
}

// Panel. The address keeps the skill, so a station can be bookmarked.
let lastFocus = null;
const PANELS = { skill: skillPanel, week: weekPanel, posting: postingPanel, route: routePanel, job: jobPanel, project: projectPanel, offers: offersPanel, profile: profilePanel, start: startPanel };
function open(kind, id = null) {
  if (!app.panel) lastFocus = document.activeElement;
  app.panel = kind; app.selected = kind === "skill" ? id : null;
  if (kind === "offers") app.offer = id;
  const hash = kind === "skill" ? `#${id}` : "";
  if (location.hash !== hash) history.pushState(null, "", hash || location.pathname);
  panel(false); redraw();
  if (kind === "skill" && app.view === "map" && !phone.matches) map.show(id);
}
function redraw() { tools(); paint(); legend(); drawLines($("#lines"), app); }
function close() {
  if (!app.panel) return;
  app.panel = null; app.selected = null; app.offer = null;
  $("#panel").hidden = true; document.body.classList.remove("with-panel");
  map.back();
  if (location.hash) history.pushState(null, "", location.pathname);
  redraw();
  if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
}
function panel(same) {
  const el = $("#panel"), top = el.scrollTop, field = same && el.contains(document.activeElement) ? document.activeElement : null, at = field && "selectionStart" in field ? [field.selectionStart, field.selectionEnd] : null;
  const again = () => { if (app.panel) panel(true); }, parts = PANELS[app.panel](app, again);
  if (!parts?.length) return close();
  el.hidden = false; document.body.classList.add("with-panel");
  el.className = `panel-${app.panel}`;
  el.replaceChildren(h("button.close", { "aria-label": "Close", onclick: close }, "×"), ...parts);
  el.scrollTop = same ? top : 0;
  if (field?.id) { const f = document.getElementById(field.id); f?.focus({ preventScroll: true }); if (f && at?.[0] != null) try { f.setSelectionRange(...at); } catch { /* not a text field */ } }
  else if (!same) { const title = $("h2", el); if (title) { title.tabIndex = -1; title.focus({ preventScroll: true }); } }
}

// Search
const find = $("#find"), hits = $("#hits");
let at = 0;
function search() {
  const q = find.value.trim().toLowerCase(), words = q.split(/\s+/);
  const score = (s) => { const n = s.name.toLowerCase(), all = `${n} ${s.terms.join(" ").toLowerCase()} ${s.lesson.summary.toLowerCase()}`; return n.startsWith(q) ? 3 : words.every((w) => n.includes(w)) ? 2 : words.every((w) => all.includes(w)) ? 1 : 0; };
  const found = q ? app.state.skills.map((s) => [score(s), s]).filter(([n]) => n).sort((a, b) => b[0] - a[0]).slice(0, 7).map(([, s]) => s) : [];
  at = Math.min(at, Math.max(0, found.length - 1));
  hits.replaceChildren(...(q && !found.length ? [h("li.nothing", {}, "No station with that name")] : found.map((s, i) => { const l = app.line(s.line); return h("li", { role: "option", id: `hit-${i}`, "data-id": s.id, "aria-selected": String(i === at), style: { "--c": l.color }, onpointerdown: (e) => { e.preventDefault(); choose(s.id); } }, h("i"), s.name, h("em", {}, l.name)); })));
  hits.hidden = !q; find.setAttribute("aria-expanded", String(!!q));
  if (found.length) find.setAttribute("aria-activedescendant", `hit-${at}`); else find.removeAttribute("aria-activedescendant");
}
function choose(id) { find.value = ""; search(); find.blur(); app.onlyLine = null; keys(); open("skill", id); }
find.addEventListener("input", () => { at = 0; search(); });
find.addEventListener("blur", () => { hits.hidden = true; });
find.addEventListener("focus", () => { if (app.state) search(); });
find.addEventListener("keydown", (e) => {
  const list = $$("[data-id]", hits);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (list.length) { at = (at + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length; search(); } }
  else if (e.key === "Enter" && list[at]) choose(list[at].dataset.id);
  else if (e.key === "Escape") { find.value = ""; search(); find.blur(); }
});

$("#job").addEventListener("change", (e) => {
  const v = e.target.value;
  if (!app.person) { app.filter = v; app.goal = ""; render(); void app.refreshArticles(); }
  else if (v === "new") { e.target.value = app.road; newProject(app); }
  else if (v === "add") { e.target.value = app.road; open("job"); }
  else { setRoad(v); if (v !== "all" && !phone.matches && app.view !== "articles") open("route"); }
});
for (const b of $$("[data-view]", $(".views"))) b.addEventListener("click", () => setView(b.dataset.view));
map.setPick((id) => (id ? open("skill", id) : phone.matches ? null : close()));
document.addEventListener("keydown", (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "");
  if (e.key === "Escape" && document.activeElement !== find && !$(":popover-open")) close();
  else if (e.key === "/" && !typing) { e.preventDefault(); find.focus(); }
});
const fromAddress = () => { const id = decodeURIComponent(location.hash.slice(1)); if (id && app.skill(id)) { if (id !== app.selected) open("skill", id); } else if (app.panel === "skill") close(); };
addEventListener("popstate", fromAddress);
addEventListener("hashchange", fromAddress);

// Changes made elsewhere: the MCP server, the weekly update, the daily search, another tab.
function listen() {
  const events = new EventSource("/api/events"), again = () => void load().catch((e) => { if (/There is no map/.test(e.message)) void go({ map: "ai" }); });
  let lost = false;
  events.onopen = () => { if (lost) { again(); void app.refreshArticles(); } lost = false; };
  events.onerror = () => { lost = true; };
  events.onmessage = (m) => {
    const e = JSON.parse(m.data), week = app.panel === "week";
    if (e.type === "changed") { if (e.map === "articles") void app.refreshArticles(); else if (e.map === app.map || e.map === "people") again(); }
    else if (e.type === "refresh") { app.state.refreshing = e; if (week) { const bar = $("#progress"); if (bar) { bar.value = e.done; bar.max = Math.max(1, e.total); $("#step").textContent = e.total > 1 ? `${e.step}, ${e.done} of ${e.total}` : `${e.step}…`; } else panel(true); } }
    else if (e.type === "refreshed") { app.state.refreshing = null; if (e.map === app.map) toast(`Updated: ${count(e.count)} postings read, ${e.checked} links opened${e.broken.length ? `, ${e.broken.length} with a problem` : ""}${e.found ? `, ${e.found} new skills proposed` : ""}.`); again(); }
    else if (e.type === "refresh-failed") { app.state.refreshing = null; toast(e.message, true); if (week) panel(true); }
    else if (e.type === "adding" || e.type === "reviewing") { const el = document.getElementById(`${e.type}-${e.id}`); if (el) el.textContent = `${e.step}…`; }
  };
}

try {
  await document.fonts.load('620 25px "Sofia Sans Semi Condensed Variable"');
  await load().catch((e) => { if (app.map === "ai") throw e; app.map = "ai"; return load(); });
  map.fit(0); map.reveal(); listen(); fromAddress(); void app.refreshArticles();
  if (app.person && !app.profile() && !app.state.database) open("start");
} catch (e) { toast(e.message, true); console.error(e); }
