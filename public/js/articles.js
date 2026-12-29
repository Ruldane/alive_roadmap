// The reading list: what Claude Code found today, one ticket per article. Reading one punches the ticket.
import { api, day, h, link, toast } from "./dom.js";
import { busy, chip, names } from "./kit.js";

let data = { key: "", list: [], searches: [], goals: [] }, asked = 0;
const here = () => new Date().toLocaleDateString("en-CA");
/** A person's own goals: the jobs they go to and their projects. The general map shows every job. */
function goalsOf(app) {
  const p = app.profile();
  if (!app.person) return app.filter ? [{ goal: `job:${app.filter}`, label: app.role()?.name ?? app.filter }] : [];
  return p ? [...p.jobs.map((x) => ({ goal: x.own ? `job:${p.id}:${x.id}` : `job:${x.id}`, label: x.name })), ...p.projects.map((x) => ({ goal: `project:${p.id}:${x.id}`, label: x.name }))] : [];
}
export async function loadArticles(app) {
  const mine = goalsOf(app), key = `${app.map}|${app.person}|${mine.map((g) => g.goal)}`, turn = ++asked;
  const q = new URLSearchParams({ map: app.map, ...(app.person ? { profile: app.person } : {}) });
  for (const g of mine) q.append("goal", g.goal);
  if (app.person || mine.length) q.append("goal", "map");
  const fresh = await api(`/api/articles?${q}`);
  if (turn !== asked) return;
  // The first search for a new job or project takes minutes. Until it brings something, the general reading of the map fills the page.
  const own = fresh.list.filter((a) => a.goal !== "map"), general = !own.length && (!!app.person || mine.length > 0);
  data = { key, ...fresh, list: general || !(app.person || mine.length) ? fresh.list : own, general };
}
export const unread = () => new Set(data.list.filter((a) => !a.read).map((a) => a.url)).size;

export function drawArticles(root, app) {
  if (root.hidden) return;
  const { state } = app, mine = goalsOf(app), choices = data.general ? [] : app.person ? mine : mine.length ? [] : data.goals, goal = choices.some((g) => g.goal === app.goal) ? app.goal : "", top = root.scrollTop;
  // One page can be on the list of a job and of a project: it is one article.
  const seen = new Set(), all = data.list.filter((a) => (!goal || a.goal === goal) && !seen.has(a.url) && seen.add(a.url)), shown = all.filter((a) => !(app.person && app.hideRead && a.read)), read = all.filter((a) => a.read).length;
  const days = Map.groupBy(shown, (a) => a.found), today = here(), yesterday = new Date(Date.now() - 86_400_000).toLocaleDateString("en-CA");
  const pick = (g, label) => h("button", { "aria-pressed": String(goal === g), onclick: () => { app.goal = g; drawArticles(root, app); } }, label);
  root.replaceChildren(h("div.reading", {},
    h("header.shead", {}, h("div", {}, h("h2", {}, "Today's reading"), h("p", {}, heading(app, mine, choices.find((g) => g.goal === goal)))),
      app.person && all.length ? h("div.count", {}, h("strong", {}, read), h("span", {}, `of ${all.length} read`)) : null),
    h("div.bar", {}, choices.length > 1 ? h("div.goals", { role: "group", "aria-label": "Show the articles for" }, pick("", "All"), choices.map((g) => pick(g.goal, g.label))) : null,
      app.person && read ? h("label.switch", {}, h("input", { type: "checkbox", checked: app.hideRead, onchange: (e) => { app.hideRead = e.target.checked; app.always.set("hideRead", app.hideRead ? "1" : "0"); drawArticles(root, app); } }), h("i", { "aria-hidden": "true" }), h("span", {}, "Hide what I read")) : null,
      searching(app, goal, mine, all, root)),
    state.database ? h("p.warn", {}, state.database) : null,
    [...days].map(([found, list]) => h("section.day", {}, h("h3", {}, h("strong", {}, found === today ? "Today" : found === yesterday ? "Yesterday" : new Date(`${found}T12:00`).toLocaleDateString("en-US", { weekday: "long" })), h("span", {}, day(found).replace(/, \d+$/, ""))), h("div.tickets", {}, list.map((a) => ticket(app, a, root))))),
    shown.length ? null : h("p.nothing", {}, all.length ? "You have read everything here. New articles come tomorrow." : app.person && !mine.length ? "Add a job to your roadmap, or describe a project: the articles are chosen for it." : "No articles yet. The next search brings three or four."),
    !app.person && all.length ? h("p.quiet", {}, "Open a profile to tick what you have read, and to get articles for your own project.") : null));
  root.scrollTop = top;
}
function heading(app, mine, one) {
  if (data.general && data.list.length) return `${mine.length ? `Nothing for ${names(mine.map((g) => g.label), "or")} yet. Until then, here is` : "Add a job to your roadmap, or describe a project, to get your own articles. Until then, here is"} the general reading for ${app.state.map.name} jobs, from recognised experts.`;
  const who = one?.label ?? (app.person ? names(mine.map((g) => g.label), "and") : mine[0]?.label ?? `${app.state.map.name} jobs`);
  return `Recent work from recognised experts, chosen for ${who || "you"}. Techniques that most candidates do not know yet.`;
}
function searching(app, goal, mine, all, root) {
  const { market, database } = app.state, wanted = goal ? [goal] : mine.map((g) => g.goal), own = data.searches.filter((x) => !wanted.length || wanted.includes(x.goal)), now = own.some((x) => x.running), trouble = own.find((x) => x.problem && x.day === here()), full = !data.general && all.filter((a) => a.found === here()).length >= 4 * Math.max(1, wanted.length);
  if (database) return null;
  if (now) return busy("Claude Code is reading the web for you. It takes two or three minutes.");
  return h("div.look", {}, h("p.quiet", {}, trouble ? trouble.problem : full ? "Today's list is complete." : market.daily ? wanted.length > 6 ? "Claude Code looks every day, by itself. Your roadmaps take turns, six a day." : "Claude Code looks every day, by itself." : "The daily search is off."),
    full || (app.person && !mine.length) ? null : h("button.plain", { onclick: async () => { try { await app.post("/api/articles/find", { goals: wanted }); toast("Claude Code is looking. The articles appear here."); setTimeout(app.refreshArticles, 800); } catch (e) { toast(e.message, true); } drawArticles(root, app); } }, "Look now"));
}

function ticket(app, a, root) {
  const text = h("span.stamp", {}, a.read ? ["Read", h("small", {}, day(a.read).replace(/, \d+$/, ""))] : "Mark as read");
  const box = app.person ? h("input", { type: "checkbox", id: `read-${a.id}`, checked: !!a.read, "aria-label": `I have read "${a.title}"`, onchange: async (e) => {
    const on = e.target.checked, was = a.read;
    // Every copy of this article changes at once, before the server answers.
    const set = (v) => { for (const x of data.list) if (x.url === a.url) x.read = v; };
    set(on ? here() : null); card.classList.toggle("read", on); text.replaceChildren(...(on ? ["Read", h("small", {}, day(here()).replace(/, \d+$/, ""))] : ["Mark as read"]));
    try { await app.post("/api/article/read", { id: a.id, read: on }); } catch (x) { set(was); toast(x.message, true); drawArticles(root, app); }
  } }) : null;
  const skill = a.skills.map(app.skill).find(Boolean), line = skill && app.line(skill.line);
  const card = h("article.ticket", { class: `ticket${a.read ? " read" : ""}`, style: { "--c": line?.color ?? "#0a2f8f", "--on": line?.ink ?? "#fff" } },
    h("div.face", {}, h("p.from", {}, h("b", {}, a.by), `${day(a.published)}${a.minutes ? `, ${a.minutes} min` : ""}`), h("h4", {}, link(a.url, {}, a.title)), h("p", {}, a.about), h("p.edge", {}, h("strong", {}, "What it gives you: "), a.why), h("div.chips", {}, a.skills.map((id) => chip(app, id)))),
    box ? h("label.punch", {}, box, h("i", { "aria-hidden": "true" }), text) : h("p.punch", {}, h("span.stamp", {}, a.minutes ? [`${a.minutes}`, h("small", {}, "minutes")] : "")));
  return card;
}
