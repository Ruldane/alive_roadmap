// Today: say how much time there is, and get one session. Every job and every project of the person is weighed.
import { day, h, icon, link, toast } from "./dom.js";
import { alert, draft, names, work } from "./kit.js";
import { placed, shortTitle } from "./skill.js";

const TIMES = [15, 30, 45, 60, 90], DO = { learn: "Learn", try: "Try it", check: "Check", read: "Read" };
const long = (n) => (n >= 90 ? `${Math.floor(n / 60)} h ${n % 60 ? `${n % 60} min` : ""}`.trim() : `${n} min`);
export const ticked = (s) => s.steps.filter((x) => x.done).length;
export const sessionOf = (app) => app.sessions.sessions.find((s) => String(s.id) === app.at.id);

const plan = (app, d, body) => work(d, "Choosing…", app.render, async () => { const { id } = await app.post("/api/session/plan", body); await app.loadSessions(); await app.go({ menu: "today", id: String(id) }, { replace: true }); });
export function planPage(app) {
  const me = app.human(), d = draft(app, "session", () => ({ minutes: Number(app.always.get("minutes")) || 30 }));
  if (app.state.database) return [h("p.warn", {}, app.state.database)];
  if (!me) return [h("div.blank", {}, h("h2", {}, "A session is made for somebody"), h("p", {}, "Open a profile, or create one, with the button at the top right. Then come back here."))];
  if (!app.sessions.ready) return [h("div.blank", {}, h("h2", {}, "Nothing to choose from yet"), h("p", {}, "Add a job you want, or a project. The session comes from them."), h("button.go", { onclick: () => void app.go({ menu: "jobs", map: app.map, id: "add" }) }, "Add a job"))];
  return [h("form.sheet.narrow.start.time", { onsubmit: (e) => { e.preventDefault(); void plan(app, d, { minutes: d.minutes }); } },
    h("fieldset", {}, h("legend", {}, "How much time do you have?"), h("div.times", {}, TIMES.map((n) => h("label", {}, h("input", { type: "radio", name: "minutes", id: `minutes-${n}`, value: n, checked: d.minutes === n, onchange: () => { d.minutes = n; app.always.set("minutes", String(n)); } }), h("span", {}, long(n)))))),
    h("button.go.large", { type: "submit", id: "plan-session", disabled: !!d.working }, d.working || "Plan my session"), alert(d.error))];
}

function source(x) {
  return h("li", {}, link(x.where ? placed(x, x.where) : x.url, { class: x.type }, h("strong", {}, shortTitle(x))), h("span", {}, `${x.by}${x.minutes ? `, ${long(x.minutes)} in all` : ""}`), x.where ? h("span.spot", {}, h("b", {}, "Go to: "), x.where) : null);
}
function step(app, s, x, i, next) {
  const id = `step-${s.id}-${i}`;
  const mark = async (on) => {
    const was = x.done; x.done = on ? "now" : undefined; app.render();
    try { await app.post("/api/session/step", { id: s.id, step: i, done: on }); await app.loadSessions(); if (x.article) void app.refreshArticles(); } catch (e) { x.done = was; toast(e.message, true); app.render(); }
  };
  return h("li", { class: [x.done ? "done" : "", i === next ? "next" : ""].join(" ").trim() || null },
    h("input", { type: "checkbox", id, checked: !!x.done, onchange: (e) => void mark(e.target.checked) }),
    h("div", {}, h("p.kind", {}, h("b", {}, DO[x.kind]), h("span", {}, `${x.minutes} min`)), h("label", { for: id }, x.text),
      x.article ? h("p.small", {}, link(x.article.url, {}, "Open the article"), `, by ${x.article.by}`) : null, x.note ? h("p", {}, x.note) : null,
      x.list ? h("ul.dots", {}, x.list.map((t) => h("li", {}, t))) : null, x.sources?.length ? h("ul.places", {}, x.sources.map(source)) : null));
}
export function sessionPage(app) {
  const s = sessionOf(app), d = draft(app, `session ${s.id}`), done = ticked(s), all = done === s.steps.length, next = s.steps.findIndex((x) => !x.done), { learnt, points } = s.now;
  const station = () => void app.go(s.map ? { menu: "maps", map: s.map, open: s.station } : { menu: "projects", id: s.project, tab: "", open: s.station });
  const known = async () => {
    try { await app.post(s.map ? "/api/status" : "/api/project/status", s.map ? { map: s.map, id: s.station, status: "known" } : { id: s.project, station: s.station, status: "known" }); await app.load(); await Promise.allSettled([app.loadProjects(), app.loadSessions()]); toast(`${s.name} is marked as known.`); } catch (e) { toast(e.message, true); }
  };
  const fresh = s === app.sessions.sessions[0] && !done;
  return [h("div.sheet.narrow", {}, h("p.lead", {}, s.summary),
    h("ol.steps", {}, s.steps.map((x, i) => step(app, s, x, i, next))),
    all ? h("div.finished", { role: "status" }, h("h2", {}, "Session done"), h("p", {}, points === null ? `${s.name} is no longer among your next stations.` : learnt < points ? `${learnt} of the ${points} points of ${s.name} are done. The next session goes on from there.` : `All ${points} points of ${s.name} are done. If you can do what the check asks, mark it as known.`),
      h("div.acts", {}, points !== null && learnt === points ? h("button.go", { id: "session-known", onclick: known }, `I know ${s.name}`) : null, h("button.btn", { onclick: () => void app.go({ id: "new" }) }, "Plan another session"))) : null,
    h("div.acts.after", {}, fresh ? h("button.btn", { id: "session-other", disabled: !!d.working, onclick: () => void plan(app, d, { minutes: s.minutes, other: true }) }, icon("arrows-clockwise"), h("span", {}, d.working || "Something else")) : null, h("button.btn", { onclick: station }, icon("book-open"), h("span", {}, "The whole station"))),
    alert(d.error))];
}
export const aboutSession = (s) => `${long(s.minutes)}${s.by === "claude" ? `, for ${names(s.goals)}` : ""}. ${s.why}`;
export const sessionDay = (s) => (s.day === new Date().toISOString().slice(0, 10) ? "Today" : day(s.day).replace(/, \d+$/, ""));
export { long };
