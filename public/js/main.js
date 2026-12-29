// The page: where the reader is, who they are, and what the parts share. Each menu lives in its own file.
import { $, $$, api, count, h, icon, toast } from "./dom.js";
import { articlesPage, loadArticles, unread } from "./articles.js";
import { askPage } from "./askmap.js";
import { aboutLetter, isLetter, letterOf, letterPage } from "./letter.js";
import { drawLines } from "./lines.js";
import * as map from "./map.js";
import { jobPage, keptPage, planPanel, profilePanel, routePage, startPage } from "./mine.js";
import { inkOn } from "./colors.js";
import { colorOf } from "./net.js";
import { offersPage } from "./offers.js";
import { editPanel, isEmpty, newPage, originPage, stationPanel, stationsPage, waitingPage } from "./projects.js";
import { drawLook, drawMenus, drawPeople, drawSide } from "./side.js";
import { skillPanel } from "./skill.js";
import { aboutSession, planPage, sessionOf, sessionPage } from "./today.js";
import { readAgain } from "./teachback.js";
import { postingPanel, weekPanel } from "./week.js";

const keep = (box) => ({ get: (k) => { try { return box().getItem(`roadmap.${k}`); } catch { return null; } }, set: (k, v) => { try { box().setItem(`roadmap.${k}`, v); } catch { /* private window */ } } });
/** The person lasts as long as the tab: a new visit always opens on the market, with nobody's marks. */
const visit = keep(() => sessionStorage), always = keep(() => localStorage);
const phone = matchMedia("(max-width: 760px)");
/** A skill counts as part of a job when at least this share of its postings ask for it. */
const PART_OF_JOB = 0.12;
const KNOWN = ["known", "proven"];

/** The address says where the reader is: #/jobs/ai/ai-engineer/offers?open=rag. Back and forward work, and a page can be kept. */
const PARTS = { today: ["id"], maps: ["map", "tab"], jobs: ["map", "id", "tab"], projects: ["id", "tab"], offers: ["map", "id"], articles: ["id"] };
function read(hash) {
  const [path, query] = hash.slice(1).split("?"), [, menu, ...rest] = path.split("/").map(decodeURIComponent);
  if (!path.startsWith("/")) return path ? { menu: "maps", map: "ai", open: decodeURIComponent(path) } : { menu: "maps" }; // an address of the first version: #rag
  return { menu, ...Object.fromEntries((PARTS[menu] ?? []).map((k, i) => [k, rest[i] ?? ""])), open: new URLSearchParams(query).get("open") ?? "" };
}
function write(at) {
  const parts = PARTS[at.menu].map((k) => encodeURIComponent(at[k] ?? ""));
  while (parts.length && !parts.at(-1)) parts.pop();
  return `#/${[at.menu, ...parts].join("/")}${at.open ? `?open=${encodeURIComponent(at.open)}` : ""}`;
}

const app = {
  state: null, map: "ai", person: visit.get("person") ?? "", at: { menu: "maps", map: "ai", id: "", tab: "map", open: "" }, last: {}, hideRead: always.get("hideRead") === "1",
  projects: [], openings: { list: [], sending: [], jobs: [] }, sessions: { ready: false, sessions: [] }, letters: { letters: [], ready: false, used: false, next: null }, panel: null, onlyLine: null, posting: null,
  // Who is looking. Nothing personal exists on a general map.
  human: () => app.state.people.find((p) => p.id === app.person),
  profile: () => (app.person ? app.state.profiles.find((p) => p.id === app.person) : undefined),
  /** Every job the person goes to, on every map. */
  myJobs: () => app.human()?.roadmaps.flatMap((r) => r.jobs.map((j) => ({ ...j, map: r.map, field: r.field }))) ?? [],
  mark: (id) => app.profile()?.status[id],
  status: (id) => app.mark(id)?.is ?? "unmarked",
  has: (id) => KNOWN.includes(app.status(id)),
  // What is on show
  project: () => (app.at.menu === "projects" ? app.projects.find((p) => p.id === app.at.id) : undefined),
  aim: () => (app.at.menu === "jobs" ? app.profile()?.jobs.find((x) => x.id === app.at.id) : undefined),
  /** The job that gives the numbers: one of the market, or one of the person's. */
  role: () => (app.at.menu === "jobs" ? app.aim() ?? app.state.roles.find((r) => r.id === app.at.id) : undefined),
  job: () => app.role()?.id ?? "",
  skill: (id) => app.state.skills.find((s) => s.id === id),
  /** The lines and stations being drawn: those of a field, or those of a project. */
  scene() { const p = app.project(); return p ? { map: { id: "project" }, place: `projects/${p.id}`, lines: p.lines, skills: p.stations.map((s) => ({ ...s, prereqs: s.needs })) } : app.state; },
  /** The colour this person chose for a line. The general map keeps its own. */
  tint: (id, from = app.state) => app.human()?.look.lines[`${from.place ?? from.map.id}/${id}`] ?? "",
  line(id, from = app.state) { const i = from.lines.findIndex((l) => l.id === id), color = colorOf(id, i, from.map.id, app.tint(id, from)); return { ...from.lines[i], number: i + 1, color, ink: inkOn(color) }; },
  share: (s) => (app.aim()?.shares ? app.aim().shares[s.id] ?? 0 : app.job() ? s.demand?.byRole?.[app.job()] ?? 0 : s.demand?.overall ?? null),
  trend: (s) => (app.job() ? s.trend?.byRole?.[app.job()] : s.trend?.overall) ?? null,
  lit() {
    if (app.panel === "posting" && app.posting) return new Set(app.posting.skills.map((s) => s.id));
    if (!app.job()) return null;
    return new Set([...app.state.skills.filter((s) => app.share(s) >= PART_OF_JOB).map((s) => s.id), ...(app.aim()?.route?.stops.map((s) => s.skill) ?? [])]);
  },
  stops: () => (app.panel === "posting" ? [] : app.aim()?.route?.stops.map((s) => s.skill) ?? []),
  phone: () => phone.matches,
  go, open, close, setPerson, setStatus, load, render, redraw, loadProjects, loadOpenings, loadSessions, loadLetters,
  post: (path, body = {}, signal) => api(path, { map: app.map, ...(app.person ? { profile: app.person } : {}), ...body }, signal),
  /** Runs an action, then shows the new state. True when it worked. */
  async act(path, body, said) { try { const r = await app.post(path, body); await load(); if (said) toast(typeof said === "function" ? said(r) : said); return r ?? true; } catch (e) { toast(e.message, true); return null; } },
  refreshArticles: () => loadArticles(app).then(render).catch(() => {}),
  always, visit,
};

// Reading the data ---------------------------------------------------------------------------------------------------
let asked = 0;
async function load(which = app.map) {
  const turn = ++asked, before = app.state, fresh = await api(`/api/state?map=${encodeURIComponent(which)}`);
  if (turn !== asked) return false; // a newer question is on its way
  // The pages are read from the disk, so after an update they are newer than a server that was left running.
  if (!fresh.maps?.[0]?.jobs) throw new Error("The app was updated while it was running. Stop it with Ctrl+C in its terminal, then run npm start again.");
  app.state = fresh; app.map = fresh.map.id;
  if (app.person && !fresh.database && !app.human()) { app.person = ""; visit.set("person", ""); app.projects = []; if (before) toast("This profile was deleted."); }
  if (before) { app.at = settle(app.at); wear(); render(); }
  if (before?.map.id === fresh.map.id && app.scene() === fresh) {
    const old = new Set(before.skills.map((s) => s.id)), added = fresh.skills.filter((s) => !old.has(s.id));
    if (added.length) { map.flash(added.map((s) => s.id)); toast(added.length === 1 ? `New station: ${added[0].name}` : `${added.length} new stations on the map`); }
  }
  return true;
}
const NO_SESSIONS = { ready: false, sessions: [] }, NO_LETTERS = { letters: [], ready: false, used: false, next: null };
const mine = (path, empty) => (app.person && !app.state.database ? api(`${path}?profile=${encodeURIComponent(app.person)}`) : Promise.resolve(empty));
async function loadProjects() { const who = app.person, list = await mine("/api/projects", []); if (who === app.person) { app.projects = list; app.at = settle(app.at); render(); } }
async function loadOpenings() { const who = app.person, all = await mine("/api/openings", { list: [], sending: [], jobs: [] }); if (who === app.person) { app.openings = all; render(); } }
async function loadSessions() { const who = app.person, all = await mine("/api/sessions", NO_SESSIONS); if (who === app.person) { app.sessions = all; if (app.at.menu === "today") app.at = settle(app.at); render(); } }
async function loadLetters() { const who = app.person, all = await mine("/api/letters", NO_LETTERS); if (who === app.person) { app.letters = all; if (app.at.menu === "articles") app.at = settle(app.at); render(); } }
const quietly = (work) => work().catch((e) => console.warn(e.message));

// Where the reader is ------------------------------------------------------------------------------------------------
/** Turns an address, even an old or a wrong one, into a place that exists for this person. */
function settle(want) {
  const { state } = app, at = { map: "", id: "", tab: "", open: "", ...want }, fields = state.maps.map((m) => m.id), me = app.human(), small = phone.matches;
  if (!PARTS[at.menu]) at.menu = "maps";
  if (at.menu === "today") { const { sessions } = app.sessions, now = new Date().toISOString().slice(0, 10); if (!["new", "ask"].includes(at.id) && !sessions.some((s) => String(s.id) === at.id)) at.id = sessions[0]?.day === now ? String(sessions[0].id) : "new"; at.open = ""; at.tab = ""; }
  if (at.menu === "today" && !me && at.id === "ask") at.id = "new";
  if (at.menu === "articles" && isLetter(at.id)) { const all = app.letters.letters; if (!me) at.id = ""; else if (!all.some((l) => `letter-${l.id}` === at.id)) at.id = all.length ? `letter-${all[0].id}` : "letter"; }
  if (at.menu === "maps") { if (!fields.includes(at.map)) at.map = app.map; at.id = ""; if (!["map", "list"].includes(at.tab)) at.tab = small ? "list" : "map"; }
  if (at.menu === "jobs") {
    const all = me ? app.myJobs() : state.maps.flatMap((m) => m.jobs.map((j) => ({ ...j, map: m.id }))), one = all.find((j) => j.map === at.map && j.id === at.id);
    if (!one && !(me && at.id === "add")) { const first = all.find((j) => j.map === (at.map || app.map)) ?? all[0]; Object.assign(at, first ? { map: first.map, id: first.id, tab: "" } : { map: at.map || app.map, id: "add", tab: "" }); }
    if (!fields.includes(at.map)) at.map = app.map;
    const tabs = at.id === "add" ? [""] : me ? ["map", "route", "offers", "articles"] : ["map", "list"];
    if (!tabs.includes(at.tab)) at.tab = small ? tabs[1] ?? "" : tabs[0];
  }
  if (at.menu === "projects") {
    if (at.id !== "new" && !app.projects.some((p) => p.id === at.id)) Object.assign(at, { id: app.projects[0]?.id ?? "new", tab: "", open: "" });
    const p = app.projects.find((x) => x.id === at.id), tabs = at.id === "new" ? [""] : ["map", "stations", ...(p?.offer ? ["offer"] : p?.document ? ["document"] : []), "articles"];
    if (!tabs.includes(at.tab)) at.tab = small ? tabs[1] ?? "" : tabs[0];
    if (at.open && !(at.id === "new" ? me && /^((fresh|kept):|document$)/.test(at.open) : p?.stations.some((s) => s.id === at.open))) at.open = "";
  }
  if (at.menu === "offers" && at.id === "kept" && (!me || !fields.includes(at.map))) Object.assign(at, { map: "", id: "", open: "" });
  if (["maps", "jobs"].includes(at.menu) && at.open && at.map === app.map && !app.skill(at.open)) at.open = "";
  return at;
}
/** Goes somewhere. What is not said stays as it is inside a menu; another menu opens where the reader left it. */
async function go(to = {}, { replace = false } = {}) {
  const same = !to.menu || to.menu === app.at.menu, next = { ...(same ? app.at : app.last[to.menu] ?? {}), open: "", ...to };
  if (!same) app.last[app.at.menu] = { ...app.at, open: "" };
  document.body.classList.remove("with-side");
  await arrive(next, replace);
}
let turn = 0;
async function arrive(want, replace = false) {
  const now = ++turn, before = app.at;
  let at = settle(want);
  if (app.state.maps.some((m) => m.id === at.map) && at.map !== app.map) {
    try { document.body.classList.add("loading"); const from = app.at; app.at = { ...from, open: "" }; if (!(await load(at.map))) return; } catch (e) { toast(e.message, true); return; } finally { document.body.classList.remove("loading"); }
    if (now !== turn) return;
    at = settle(want);
  }
  const moved = ["menu", "map", "id", "tab"].some((k) => at[k] !== before[k]);
  if (moved || at.open) app.panel = null;
  if (at.menu !== before.menu || at.map !== before.map || at.id !== before.id) app.onlyLine = null;
  if (!before.open && at.open) lastFocus = document.activeElement;
  app.at = at;
  const hash = write(at);
  if (hash !== location.hash) history[replace ? "replaceState" : "pushState"](null, "", hash);
  render(moved);
  if (at.open && at.tab === "map" && !phone.matches) map.show(at.open); else if (before.open && !at.open && !moved) { map.back(); restore(); }
}
/** The look goes with the person. It is put on when it changes, so that a click is never undone by an answer that was on its way. */
let worn = "";
function wear() { const mode = app.human()?.look.mode ?? "", now = `${app.person} ${mode}`; if (now === worn) return; worn = now; if (mode) window.look.choice = mode; }
async function setPerson(id) {
  app.person = id; visit.set("person", id); app.last = {}; app.projects = []; app.openings = { list: [], sending: [], jobs: [] }; app.sessions = NO_SESSIONS; app.letters = NO_LETTERS; app.panel = null;
  // The maps of a person come first: a field where they have no job is not where they start.
  const theirs = app.human()?.roadmaps.filter((r) => r.jobs.length).map((r) => r.map) ?? [], away = app.at.menu === "maps" && theirs.length && !theirs.includes(app.at.map);
  await arrive({ ...app.at, open: "", ...(away ? { map: theirs[0] } : {}) }, true);
  wear();
  await Promise.allSettled([loadProjects(), loadOpenings(), loadSessions(), loadLetters(), app.refreshArticles()]);
}

// Drawing ------------------------------------------------------------------------------------------------------------
let drawn = "";
function render(fresh = false) {
  const { state, at } = app, p = app.project(), scene = app.scene(), waiting = at.menu === "projects" && p && isEmpty(p), lines = scene.lines.map((l) => ({ ...l, own: app.tint(l.id, scene) }));
  const view = waiting || !["map", "list"].includes(at.tab) ? "page" : at.tab;
  document.title = `${title()} | Skills Map`;
  document.body.classList.toggle("personal", !!app.person);
  document.body.dataset.menu = at.menu;
  drawMenus(app); drawLook(app); drawPeople(app); drawSide(app); head();
  for (const [id, on] of [["map", view === "map"], ["lines", view === "list"], ["page", view === "page"]]) $(`#${id}`).hidden = !on;
  if (view === "map") {
    const key = JSON.stringify([document.documentElement.dataset.look, p ? `${app.person}/${p.id}` : state.map.id, lines, scene.skills.map((x) => [x.id, x.name, x.line, x.prereqs])]);
    if (key !== drawn) { const first = !drawn || JSON.parse(drawn)[1] !== JSON.parse(key)[1]; drawn = key; map.draw({ ...scene, lines }); map.fit(0); if (first) map.reveal(); }
    legend(); keys(); paint();
  } else if (view === "list") drawLines($("#lines"), app);
  else fill($("#page"), page(), fresh);
  panel(fresh);
}
/** Text is being typed and lists are being read while the page redraws: focus, selection and scroll stay. */
function fill(box, kids, fresh) {
  const top = box.scrollTop, field = !fresh && box.contains(document.activeElement) ? document.activeElement : null, at = field && "selectionStart" in field ? [field.selectionStart, field.selectionEnd] : null;
  box.replaceChildren(...kids.flat().filter(Boolean));
  box.scrollTop = fresh ? 0 : top;
  if (field?.id) { const f = document.getElementById(field.id); f?.focus({ preventScroll: true }); if (f && at?.[0] != null) try { f.setSelectionRange(...at); } catch { /* not a text field */ } }
}
function page() {
  const { at } = app;
  if (at.menu === "today") return at.id === "ask" ? askPage(app) : sessionOf(app) ? sessionPage(app) : planPage(app);
  if (at.menu === "jobs") return at.id === "add" ? (app.profile() ? jobPage(app, render) : startPage(app, render)) : at.tab === "offers" ? offersPage(app, { map: at.map, job: at.id }) : at.tab === "articles" ? articlesPage(app, app.goal("job", at.map, at.id)) : routePage(app);
  if (at.menu === "projects") return at.id === "new" ? newPage(app, render) : isEmpty(app.project()) ? waitingPage(app) : at.tab === "articles" ? articlesPage(app, app.goal("project", "projects", at.id)) : ["offer", "document"].includes(at.tab) ? originPage(app) : stationsPage(app);
  if (at.menu === "offers") return at.id === "kept" ? keptPage(app, render) : offersPage(app, at.map ? { map: at.map, job: at.id } : null);
  return isLetter(at.id) ? letterPage(app) : articlesPage(app, at.id);
}
/** The name of a reading list, as the server knows it. */
app.goal = (kind, on, id) => (kind === "project" ? `project:${app.person}:${id}` : app.state.maps.find((m) => m.id === on)?.jobs.some((j) => j.id === id) ? `job:${id}` : `job:${app.person}:${id}`);

const n = (x, one, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;
function title() {
  const { at, state } = app;
  if (at.menu === "today") return at.id === "ask" ? "Ask your map" : sessionOf(app)?.name ?? "Today";
  if (at.menu === "maps") return state.map.name;
  if (at.menu === "jobs") return at.id === "add" ? "Add a job" : app.role()?.name ?? "Jobs";
  if (at.menu === "projects") return app.project()?.name ?? "New project";
  if (at.menu === "offers") return at.id === "kept" ? "Offers you keep" : app.openings.jobs.find((j) => j.map === at.map && j.job === at.id)?.name ?? "Fresh offers";
  if (isLetter(at.id)) { const l = letterOf(app); return l ? `The market, ${new Date(`${l.day}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" })}` : "Weekly letter"; }
  return "Articles";
}
/** The title of the place, what matters about it in one line, its actions and its tabs. */
function head() {
  const { at, state } = app, p = app.project(), aim = app.aim(), role = app.role(), of = state.map.name;
  let about = "", acts = [], tabs = [];
  const act = (label, name, click, note) => h("button.btn", { "data-act": label, "aria-expanded": note === undefined ? null : String(note), onclick: click }, icon(name), h("span", {}, label));
  const toggle = (label, name, kind) => act(label, name, () => (app.panel === kind ? close() : open(kind)), app.panel === kind);
  const left = (stops, has, hours) => { const rest = stops.filter((s) => !has(s)), sum = rest.reduce((t, s) => t + s.hours, 0); return rest.length ? `About ${n(sum, "hour")} left: ${n(Math.ceil(sum / hours), "week")} at ${n(hours, "hour")} a week.` : stops.length ? "You have reached the end." : ""; };
  if (at.menu === "maps") {
    const known = state.skills.filter((s) => app.has(s.id)).length;
    about = `${app.profile() ? `You know ${known} of the ${state.skills.length} skills` : `The ${state.skills.length} skills`} ${of} jobs ask for${state.postings.count ? `, counted in ${count(state.postings.count)} real postings` : ""}.`;
    acts = [toggle("This week", "chart-line-up", "week"), toggle("Read a posting", "clipboard-text", "posting")]; tabs = [["map", "Map"], ["list", "List"]];
  } else if (at.menu === "jobs" && at.id !== "add") {
    if (aim) {
      const stops = (aim.route?.stops ?? []).filter((s) => app.skill(s.skill)), known = stops.filter((s) => app.has(s.skill)).length;
      about = stops.length ? `You know ${known} of the ${stops.length} skills on this route. ${left(stops, (s) => app.has(s.skill), aim.route.hoursPerWeek)}` : "You already know what this job asks for often.";
      const fresh = app.openings.list.filter((o) => o.map === at.map && o.job === at.id).length;
      acts = [toggle("Plan", "sliders-horizontal", "plan")]; tabs = [["map", "Map"], ["route", "Route"], ["offers", "Offers", fresh], ["articles", "Articles", unread(app, app.goal("job", at.map, at.id))]];
    } else if (role) { about = `What ${count(role.postings)} real ${role.name} postings ask for on the ${of} map.${app.person ? "" : " Open a profile to plan your route to it."}`; tabs = [["map", "Map"], ["list", "List"]]; }
  } else if (p) {
    const known = p.stations.filter((s) => KNOWN.includes(s.status)).length;
    about = isEmpty(p) ? "" : `You know ${known} of the ${n(p.stations.length, "station")}. ${left(p.stations, (s) => KNOWN.includes(s.status), p.hoursPerWeek)}`;
    acts = [toggle("Edit", "pencil-simple", "edit")]; if (!isEmpty(p)) tabs = [["map", "Map"], ["stations", "Stations"], ...(p.offer ? [["offer", "The offer"]] : p.document ? [["document", "The document"]] : []), ["articles", "Articles", unread(app, app.goal("project", "projects", p.id))]];
  } else if (at.menu === "today") about = at.id === "ask" ? "A question in your own words, answered from your jobs, your projects and the market." : sessionOf(app) ? aboutSession(sessionOf(app)) : "The app looks at the next stations of all your jobs and projects, and chooses one.";
  else if (at.menu === "projects") about = at.open === "document" ? "A specification, a brief, an outline: what it demands becomes a map." : at.open ? "Made from an offer, to show what it asks for." : "Anything: a dish, a course, a tool, a big piece of work for your company.";
  else if (at.menu === "jobs") about = "A job belongs on a map when its real postings ask for it.";
  else if (at.menu === "offers") about = at.id === "kept" ? "Postings you brought here, compared with what you know." : "Published in the last 24 hours, fully remote, open to somebody in France, in English or French, from €65,000 a year.";
  else if (isLetter(at.id)) about = aboutLetter(app);
  else about = "Recent work from people who are recognised in their field, chosen for your jobs and your projects.";
  const working = p?.work && !isEmpty(p);
  $("#head").replaceChildren(
    h("button.shut", { "aria-label": "Show the list", onclick: () => document.body.classList.toggle("with-side") }, icon("sidebar-simple")),
    h("div.title", {}, h("h1", {}, title()), about ? h("p", {}, about) : null, working ? h("p.working", { role: "status" }, h("i", { "aria-hidden": "true" }), `Claude Code is working: ${p.work.step.toLowerCase()}`) : null),
    h("div.acts", {}, acts),
    ...(tabs.length ? [h("div.tabs", { role: "group", "aria-label": "Views" }, tabs.map(([id, label, note]) => h("button", { "aria-pressed": String(at.tab === id), onclick: () => void go({ tab: id }) }, label, note ? h("b", {}, note) : null)))] : []));
}
function paint() {
  const p = app.project();
  if (p) { const at = new Map(p.stations.map((s) => [s.id, s.status])); return map.paint(app.scene(), { lit: null, share: () => 0.25, trend: () => null, selected: app.at.open, route: p.stations.map((s) => s.id), onlyLine: app.onlyLine, status: (id) => at.get(id) ?? "unmarked", has: (id) => KNOWN.includes(at.get(id)), personal: true, asked: false }); }
  map.paint(app.state, { lit: app.lit(), share: app.share, selected: app.at.open, route: app.stops(), onlyLine: app.onlyLine, status: app.status, has: app.has, trend: app.trend, personal: !!app.profile(), asked: true });
}
function legend() {
  const p = app.project(), moved = !p && !app.profile() && app.state.skills.some((s) => app.trend(s)?.moved);
  $("#legend").replaceChildren(
    h("span.say", {}, p ? "The numbers give the order to learn." : app.aim()?.route ? "The numbers give your route. Bigger station: asked for more often." : app.state.postings.count ? "Bigger station: asked for more often." : "No postings counted yet. Open This week to read them."),
    p || app.profile() ? h("span.marks", {}, p ? null : [h("i.proven"), "Proven"], h("i.known"), "Known", h("i.learning"), "To learn") : moved ? h("span.marks", {}, h("b.up", {}, "↑"), "More asked", h("b.down", {}, "↓"), "Less asked") : "");
}
function keys() {
  const scene = app.scene(), p = app.project(), has = (s) => (p ? KNOWN.includes(s.status) : app.has(s.id)), personal = p || app.profile();
  $("#keys").replaceChildren(...scene.lines.map((l) => {
    const { number, color, ink } = app.line(l.id, scene), all = scene.skills.filter((s) => s.line === l.id), known = all.filter(has).length;
    return h("button.key", { title: l.about, "aria-pressed": String(app.onlyLine === l.id), style: { "--c": color, "--on": ink }, onclick: () => { app.onlyLine = app.onlyLine === l.id ? null : l.id; keys(); paint(); } }, h("b", {}, number), h("span", {}, l.name),
      h("em", { "aria-label": personal ? `${known} of ${all.length} known` : `${all.length} skills` }, personal ? `${known}/${all.length}` : all.length));
  }));
}

async function setStatus(id, status) {
  const p = app.profile();
  if (!p) return;
  const was = p.status[id];
  if (status === "unmarked") delete p.status[id]; else p.status[id] = { is: status, on: "", from: "you" };
  render();
  try { await app.post("/api/status", { id, status }); } catch (e) { if (was) p.status[id] = was; else delete p.status[id]; render(); toast(e.message, true); }
}

// The panel on the right: a station, or one of the tools --------------------------------------------------------------
let lastFocus = null, shown = "";
const restore = () => { if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true }); lastFocus = null; };
const TOOLS = { week: weekPanel, posting: postingPanel, plan: planPanel, edit: editPanel, profile: profilePanel };
/** A skill opens on its map; the tools open over the place where the reader is. */
function open(kind, id = "") {
  if (kind === "skill") return void go(["maps", "jobs"].includes(app.at.menu) ? { open: id } : { menu: "maps", map: app.map, open: id });
  if (kind === "station") return void go({ open: id });
  if (!app.panel && !app.at.open) lastFocus = document.activeElement;
  app.panel = kind;
  if (app.at.open) { app.at = { ...app.at, open: "" }; history.pushState(null, "", write(app.at)); }
  render();
}
function close() {
  if (app.panel) { app.panel = null; render(); return restore(); }
  if (app.at.open) void go({ open: "" });
}
function redraw() { render(); }
function panel() {
  const el = $("#panel"), { at } = app, kind = app.panel ?? (at.open && at.id !== "kept" && !(at.menu === "projects" && at.id === "new") ? (at.menu === "projects" ? "station" : "skill") : null), key = kind ? `${kind} ${at.open}` : "";
  const parts = !kind ? [] : kind === "skill" ? skillPanel(app) : kind === "station" ? stationPanel(app, render) : TOOLS[kind](app, render), fresh = key !== shown;
  shown = parts?.length ? key : "";
  el.hidden = !shown; document.body.classList.toggle("with-panel", !!shown);
  if (!shown) return;
  el.className = `panel panel-${kind}`;
  fill(el, [h("button.close", { "aria-label": "Close", onclick: close }, icon("x")), ...parts], fresh);
  if (fresh) { const t = $("h2", el); if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); } }
}

// Search
const find = $("#find"), hits = $("#hits");
let mark = 0;
function search() {
  const q = find.value.trim().toLowerCase(), words = q.split(/\s+/), scene = app.scene();
  const score = (s) => { const name = s.name.toLowerCase(), all = `${name} ${(s.terms ?? []).join(" ").toLowerCase()} ${(s.lesson?.summary ?? "").toLowerCase()}`; return name.startsWith(q) ? 3 : words.every((w) => name.includes(w)) ? 2 : words.every((w) => all.includes(w)) ? 1 : 0; };
  const found = q ? scene.skills.map((s) => [score(s), s]).filter(([x]) => x).sort((a, b) => b[0] - a[0]).slice(0, 7).map(([, s]) => s) : [];
  mark = Math.min(mark, Math.max(0, found.length - 1));
  hits.replaceChildren(...(q && !found.length ? [h("li.nothing", {}, "No station with that name here")] : found.map((s, i) => { const l = app.line(s.line, scene); return h("li", { role: "option", id: `hit-${i}`, "data-id": s.id, "aria-selected": String(i === mark), style: { "--c": l.color }, onpointerdown: (e) => { e.preventDefault(); choose(s.id); } }, h("i"), s.name, h("em", {}, l.name)); })));
  hits.hidden = !q; find.setAttribute("aria-expanded", String(!!q));
  if (found.length) find.setAttribute("aria-activedescendant", `hit-${mark}`); else find.removeAttribute("aria-activedescendant");
}
function choose(id) { find.value = ""; search(); find.blur(); app.onlyLine = null; open(app.project() ? "station" : "skill", id); }
find.addEventListener("input", () => { mark = 0; search(); });
find.addEventListener("blur", () => { hits.hidden = true; });
find.addEventListener("focus", () => { if (app.state) search(); });
find.addEventListener("keydown", (e) => {
  const list = $$("[data-id]", hits);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (list.length) { mark = (mark + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length; search(); } }
  else if (e.key === "Enter" && list[mark]) choose(list[mark].dataset.id);
  else if (e.key === "Escape") { find.value = ""; search(); find.blur(); }
});
map.setPick((id) => (id ? open(app.project() ? "station" : "skill", id) : phone.matches ? null : close()));
document.addEventListener("keydown", (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "");
  if (e.key === "Escape" && document.activeElement !== find && !$(":popover-open")) { if (document.body.classList.contains("with-side")) document.body.classList.remove("with-side"); else close(); }
  else if (e.key === "/" && !typing) { e.preventDefault(); find.focus(); }
});
$(".body").addEventListener("click", (e) => { if (document.body.classList.contains("with-side") && !e.target.closest("#side, .shut")) document.body.classList.remove("with-side"); });
addEventListener("popstate", () => { if (app.state && write(app.at) !== location.hash) void arrive(read(location.hash), true); });
addEventListener("hashchange", () => { if (app.state && write(app.at) !== location.hash) void arrive(read(location.hash), true); });
addEventListener("look", () => { if (app.state) render(); });
phone.addEventListener("change", () => { if (app.state) render(); });

// Changes made elsewhere: the MCP server, the weekly update, the daily search, another tab.
function listen() {
  const events = new EventSource("/api/events"), again = () => void load().catch((e) => { if (/There is no map/.test(e.message)) void go({ menu: "maps", map: "ai" }); else console.warn(e.message); });
  let lost = false;
  events.onopen = () => { if (lost) { again(); quietly(loadProjects); quietly(loadOpenings); quietly(loadSessions); quietly(loadLetters); void app.refreshArticles(); } lost = false; };
  events.onerror = () => { lost = true; };
  events.onmessage = (m) => {
    const e = JSON.parse(m.data), week = app.panel === "week";
    if (e.type === "changed") { if (e.map === "articles") void app.refreshArticles(); else if (e.map === "projects") { quietly(loadProjects); quietly(loadSessions); } else if (e.map === "sessions") quietly(loadSessions); else if (e.map === "letters") quietly(loadLetters); else if (e.map === "explanations") { readAgain(); render(); } else if (e.map === "openings") quietly(loadOpenings); else if (e.map === app.map || e.map === "people") { again(); if (e.map === "people") { quietly(loadProjects); quietly(loadOpenings); } } }
    else if (e.type === "refresh") { app.state.refreshing = e; if (week) { const bar = $("#progress"); if (bar) { bar.value = e.done; bar.max = Math.max(1, e.total); $("#step").textContent = e.total > 1 ? `${e.step}, ${e.done} of ${e.total}` : `${e.step}…`; } else render(); } }
    else if (e.type === "refreshed") { app.state.refreshing = null; if (e.map === app.map) toast(`Updated: ${count(e.count)} postings read, ${e.checked} links opened${e.broken.length ? `, ${e.broken.length} with a problem` : ""}${e.found ? `, ${e.found} new skills proposed` : ""}.`); again(); }
    else if (e.type === "refresh-failed") { app.state.refreshing = null; toast(e.message, true); if (week) render(); }
    else if (e.type === "adding" || e.type === "reviewing") { const el = document.getElementById(`${e.type}-${e.id}`); if (el) el.textContent = `${e.step}…`; }
  };
}

try {
  await document.fonts.load('620 25px "Sofia Sans Semi Condensed Variable"');
  const want = read(location.hash), first = want.map && want.map !== "projects" ? want.map : "ai";
  await load(first).catch((e) => { if (first === "ai") throw e; return load("ai"); });
  if (app.person) await Promise.allSettled([mine("/api/projects", []).then((x) => { app.projects = x; }), mine("/api/openings", app.openings).then((x) => { app.openings = x; }), mine("/api/sessions", app.sessions).then((x) => { app.sessions = x; }), mine("/api/letters", app.letters).then((x) => { app.letters = x; })]);
  await arrive(want, true); wear();
  document.body.classList.add("ready"); listen(); void app.refreshArticles();
} catch (e) { toast(e.message, true); console.error(e); }
