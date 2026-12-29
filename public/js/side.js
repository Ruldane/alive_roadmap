// The six menus at the top, the person at the right, and the list of the open menu at the left.
import { $, h, icon, toast } from "./dom.js";
import { unread } from "./articles.js";
import { long, sessionDay, ticked } from "./today.js";

const MENUS = [["today", "Today", "clock"], ["maps", "Maps", "map-trifold"], ["jobs", "Jobs", "briefcase"], ["projects", "Projects", "compass-tool"], ["offers", "Offers", "buildings"], ["articles", "Articles", "newspaper"]];
export function drawMenus(app) {
  const news = { offers: app.openings.list.length, articles: unread(app) };
  $("#menus").replaceChildren(...MENUS.map(([id, label, name]) => h("button", { "data-menu": id, "aria-current": app.at.menu === id ? "page" : null, onclick: () => void app.go({ menu: id }) }, icon(name), h("span", {}, label), news[id] ? h("b", { "aria-label": `${news[id]} new` }, news[id] > 99 ? "99+" : news[id]) : null)));
}

/** One row of the list: a name, a small note, and a number at the right. */
const row = ({ on, name, note, count, click }) => h("button.item", { "aria-current": on ? "true" : null, onclick: click }, h("span", {}, name, note ? h("small", {}, note) : null), count === undefined || count === "" || count === 0 ? null : h("em", {}, count));
const group = (title, ...rows) => h("div.group", { role: "group", "aria-label": title }, h("h2", {}, title), rows);
const add = (label, on, click) => h("button.add", { "aria-current": on ? "true" : null, onclick: click }, icon("plus"), label);
const done = (j) => (j.all ? `${j.known}/${j.all}` : "");

const LISTS = {
  today: (app) => {
    const all = app.sessions.sessions, now = all.filter((s) => sessionDay(s) === "Today"), one = (s) => row({ on: app.at.id === String(s.id), name: s.name, note: `${sessionDay(s) === "Today" ? "" : `${sessionDay(s)}, `}${long(s.minutes)}`, count: `${ticked(s)}/${s.steps.length}`, click: () => void app.go({ id: String(s.id) }) });
    return [app.human() ? add("Plan a session", app.at.id === "new", () => void app.go({ id: "new" })) : null, now.length ? group("Today", now.map(one)) : null, all.length > now.length ? group("Before", all.filter((s) => !now.includes(s)).map(one)) : null,
      all.length ? null : h("p.hint", {}, "Your sessions stay here, with what you finished.")];
  },
  maps: (app) => [group("Fields", app.state.maps.map((m) => row({ on: m.id === app.at.map, name: m.name, note: `${m.jobs.length} jobs`, count: m.skills, click: () => void app.go({ map: m.id }) }))),
    h("p.hint", {}, "One big map for each field. The skills and the numbers come from real job postings.")],
  jobs: (app) => {
    const { at, state } = app, me = app.human(), jobs = me ? app.myJobs() : [], pick = (map, id) => () => void app.go({ map, id, ...(at.id === "add" ? { tab: "" } : {}) });
    if (!me) return [...state.maps.map((m) => group(m.name, m.jobs.map((j) => row({ on: at.map === m.id && at.id === j.id, name: j.name, count: j.postings, click: pick(m.id, j.id) })))), h("p.hint", {}, "The number is how many real postings were read for the job.")];
    return [add("Add a job", at.id === "add", () => void app.go({ id: "add", tab: "" })), ...me.roadmaps.filter((r) => r.jobs.length).map((r) => group(r.field, r.jobs.map((j) => row({ on: at.map === r.map && at.id === j.id, name: j.name, count: done(j), click: pick(r.map, j.id) })))), jobs.length ? null : h("p.hint", {}, `${me.name} has no job yet.`)];
  },
  projects: (app) => [add("New project", app.at.id === "new", () => void app.go({ id: "new", tab: "" })),
    app.projects.length ? group(app.human()?.name ? `${app.human().name}'s projects` : "Projects", app.projects.map((p) => row({ on: p.id === app.at.id, name: p.name, note: p.work ? "Claude is working" : p.problem && !p.stations.length ? "Stopped" : "", count: p.stations.length ? `${p.stations.filter((s) => ["known", "proven"].includes(s.status)).length}/${p.stations.length}` : "", click: () => void app.go({ id: p.id, ...(app.at.id === "new" ? { tab: "" } : {}) }) })))
      : h("p.hint", {}, app.human() ? "No project yet." : "Projects are private. Open a profile, or start one with your first project.")],
  offers: (app) => {
    const { at, openings } = app, me = app.human(), kept = me?.roadmaps.filter((r) => r.offers || r.map === app.map) ?? [];
    if (!me) return [h("p.hint", {}, "Offers are looked for job by job, for one person. Open a profile first.")];
    return [group("Fresh offers", row({ on: !at.map && at.id !== "kept", name: "All my jobs", count: openings.list.length, click: () => void app.go({ map: "", id: "" }) }), openings.jobs.map((j) => row({ on: at.map === j.map && at.id === j.job, name: j.name, count: openings.list.filter((o) => o.map === j.map && o.job === j.job).length, click: () => void app.go({ map: j.map, id: j.job }) }))),
      kept.length ? group("Offers you keep", kept.map((r) => row({ on: at.id === "kept" && at.map === r.map, name: r.field, count: r.offers, click: () => void app.go({ map: r.map, id: "kept" }) }))) : null];
  },
  articles: (app) => {
    const pick = (id, name) => row({ on: app.at.id === id, name, count: unread(app, id), click: () => void app.go({ id }) }), jobs = app.myJobs();
    if (!app.human()) return [group("Fields", app.state.maps.map((m) => pick(m.id, m.name))), h("p.hint", {}, "Open a profile to get articles for your own jobs and projects.")];
    return [group("Everything", pick("", "All articles")), jobs.length ? group("Jobs", jobs.map((j) => pick(app.goal("job", j.map, j.id), j.name))) : null, app.projects.length ? group("Projects", app.projects.map((p) => pick(app.goal("project", "projects", p.id), p.name))) : null];
  },
};
let before = "";
export function drawSide(app) {
  const el = $("#side"), top = before === app.at.menu ? el.scrollTop : 0;
  el.replaceChildren(...LISTS[app.at.menu](app).flat(2).filter(Boolean));
  el.scrollTop = top; before = app.at.menu;
}

// The person ---------------------------------------------------------------------------------------------------------
const people = $("#people"), who = $("#who");
people.addEventListener("beforetoggle", (e) => { if (e.newState !== "open") return; const r = who.getBoundingClientRect(); people.style.right = `${Math.max(8, innerWidth - r.right)}px`; people.style.top = `${r.bottom + 8}px`; });
const shut = () => { if (people.matches(":popover-open")) people.hidePopover(); };
let last = "";
export function drawPeople(app) {
  const { state } = app, me = app.human(), key = JSON.stringify([state.people.map((p) => [p.id, p.name, p.roadmaps.map((r) => r.field)]), state.database, app.person, app.profile()?.waiting.length]);
  if (key === last) return; // a menu that is open must not lose what is being typed in it
  last = key;
  const waiting = app.profile()?.waiting.length;
  who.replaceChildren(...[icon(me ? "user" : "globe"), h("span", {}, me?.name ?? "Nobody's marks"), waiting ? h("b", {}, waiting) : null, icon("caret-down")].filter(Boolean));
  const name = h("input", { id: "new-name", maxlength: 40, placeholder: "Name", autocomplete: "off" });
  const line = (on, name, title, note, click) => h("button.row", { "aria-current": on ? "true" : null, onclick: () => { shut(); click(); } }, icon(name), h("strong", {}, title), h("span", {}, note));
  people.replaceChildren(...[
    line(!me, "globe", "Nobody's marks", "The market, as it is", () => void app.setPerson("")),
    state.people.map((p) => line(p.id === app.person, "user", p.name, p.roadmaps.map((r) => r.field).join(", ") || "No job yet", () => void app.setPerson(p.id))),
    app.profile() ? h("button.btn.wide", { onclick: () => { shut(); app.open("profile"); } }, icon("sliders-horizontal"), `${me.name}'s profile and apps`) : null,
    state.database ? h("p.warn", {}, state.database) : h("form", { onsubmit: async (e) => {
      e.preventDefault();
      if (!name.value.trim()) return name.focus();
      try { const { id } = await app.post("/api/profile/new", { name: name.value.trim(), jobs: app.at.menu === "jobs" && app.role() ? [app.at.id] : [], hoursPerWeek: 8 }); shut(); await app.load(); await app.setPerson(id); } catch (x) { toast(x.message, true); }
    } }, h("label", { for: "new-name" }, "New profile"), h("div", {}, name, h("button.go", { type: "submit" }, "Create")))].flat().filter(Boolean));
}
