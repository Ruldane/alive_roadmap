// The reading list: three or four recent articles a day for each job and each project.
import { api, day, h, icon, link, toast } from "./dom.js";
import { busy } from "./kit.js";

let data = { list: [], searches: [] }, asked = 0;
const here = () => new Date().toLocaleDateString("en-CA");
export async function loadArticles(app) {
  const turn = ++asked, me = app.human(), ask = (map, goals) => api(`/api/articles?${new URLSearchParams([["map", map], ...(me ? [["profile", me.id]] : []), ...goals.map((g) => ["goal", g])])}`);
  if (app.state.database) return;
  // A person reads what was chosen for their jobs and projects. Nobody in particular reads what every field found.
  const own = me ? [...me.roadmaps.filter((r) => r.jobs.length).map((r) => [r.map, r.jobs.map((j) => app.goal("job", r.map, j.id))]), ...(app.projects.length ? [["ai", app.projects.map((p) => app.goal("project", "projects", p.id))]] : [])] : app.state.maps.map((m) => [m.id, []]);
  const got = await Promise.all(own.map(([map, goals]) => ask(map, goals)));
  if (turn !== asked) return;
  data = { list: got.flatMap((x) => x.list).sort((a, b) => b.found.localeCompare(a.found) || b.id - a.id), searches: got.flatMap((x) => x.searches) };
}
const of = (app, id) => { const seen = new Set(); return data.list.filter((a) => (!id || a.goal === id || (!app.person && a.map === id)) && !seen.has(a.url) && seen.add(a.url)); };
export const unread = (app, id = "") => (app.human() ? of(app, id).filter((a) => !a.read).length : 0);

export function articlesPage(app, id) {
  const { state } = app, me = app.human(), all = of(app, id), shown = all.filter((a) => !(me && app.hideRead && a.read)), read = all.filter((a) => a.read).length;
  const days = Map.groupBy(shown, (a) => a.found), today = here(), yesterday = new Date(Date.now() - 86_400_000).toLocaleDateString("en-CA");
  if (state.database) return [h("p.warn", {}, state.database)];
  const goals = me ? (id ? [id] : [...app.myJobs().map((j) => app.goal("job", j.map, j.id)), ...app.projects.map((p) => app.goal("project", "projects", p.id))]) : [];
  return [h("div.sheet", {},
    h("div.bar", {}, me && all.length ? h("label.switch", {}, h("input", { type: "checkbox", id: "hide-read", checked: app.hideRead, onchange: (e) => { app.hideRead = e.target.checked; app.always.set("hideRead", app.hideRead ? "1" : "0"); app.render(); } }), h("i", { "aria-hidden": "true" }), h("span", {}, `Hide what I read (${read} of ${all.length})`)) : null, searching(app, goals, all)),
    [...days].map(([found, list]) => h("section.day", {}, h("h2", {}, found === today ? "Today" : found === yesterday ? "Yesterday" : day(found)), h("ul.reads", {}, list.map((a) => article(app, a))))),
    shown.length ? null : h("div.blank", {}, h("h2", {}, all.length ? "You have read everything here" : "No articles yet"), h("p", {}, all.length ? "New ones come with the next search." : !me ? "The next search brings three or four for each field." : goals.length ? "Look now, or wait for the daily search. It brings three or four at a time." : "Add a job or a project: the articles are chosen for it.")))];
}
function searching(app, goals, all) {
  const own = data.searches.filter((x) => goals.includes(x.goal)), trouble = own.find((x) => x.problem && x.day === here()), full = goals.length && all.filter((a) => a.found === here()).length >= 4 * goals.length;
  if (own.some((x) => x.running)) return busy("Claude Code is reading the web for you. It takes two or three minutes.");
  return h("div.look", {}, h("p.quiet", {}, trouble ? trouble.problem : full ? "Today's list is complete." : app.state.market.daily ? goals.length > 6 ? "Claude Code looks every day, six lists a day." : "Claude Code looks every day." : "The daily search is off."),
    full || !goals.length ? null : h("button.btn", { id: "find-articles", onclick: async (e) => { e.target.disabled = true; const project = goals.find((g) => g.startsWith("project:")), job = app.myJobs().find((j) => app.goal("job", j.map, j.id) === goals[0]); try { await app.post("/api/articles/find", { map: project && goals.length === 1 ? app.map : job?.map ?? app.map, goals }); toast("Claude Code is looking. The articles appear here."); setTimeout(app.refreshArticles, 900); } catch (x) { toast(x.message, true); e.target.disabled = false; } } }, icon("magnifying-glass"), "Look now"));
}
function article(app, a) {
  const mark = async (on) => {
    const set = (v) => { for (const x of data.list) if (x.url === a.url) x.read = v; }, was = a.read;
    set(on ? here() : null); app.render(); // every copy of this article changes at once, before the server answers
    try { await app.post("/api/article/read", { id: a.id, read: on }); } catch (x) { set(was); toast(x.message, true); app.render(); }
  };
  const to = (s) => (a.map === "projects" ? { menu: "projects", id: a.goal.split(":")[2], tab: "", open: s.id } : { menu: "maps", map: a.map, open: s.id });
  return h("li.read", { class: a.read ? "read over" : "read" },
    h("p.from", {}, h("b", {}, a.by), h("span", {}, day(a.published)), a.minutes ? h("span", {}, `${a.minutes} min`) : null), h("h3", {}, link(a.url, {}, a.title)), h("p", {}, a.about), h("p", {}, h("strong", {}, "What it gives you: "), a.why),
    h("div.foot", {}, h("div.chips", {}, a.teaches.map((s) => h("button.tag", { onclick: () => void app.go(to(s)) }, s.name))), app.human() ? h("label.tick", {}, h("input", { type: "checkbox", id: `read-${a.id}`, checked: !!a.read, "aria-label": `I have read "${a.title}"`, onchange: (e) => void mark(e.target.checked) }), a.read ? `Read ${day(a.read).replace(/, \d+$/, "")}` : "Mark as read") : null));
}
