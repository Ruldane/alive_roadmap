// The general map's own tools: what moved this week, and reading a posting without a profile.
import { count, day, h, link, pct, spark, toast } from "./dom.js";
import { alert, askAssistant, busy, chip, draft, input, noKey, work } from "./kit.js";

export function weekPanel(app, again) {
  const { state } = app, { postings: p, market, refreshing: run, proposals, ai } = state, d = draft(app, "week", () => ({ adding: new Set() }));
  const bad = state.skills.flatMap((s) => s.resources.filter((r) => !r.checked.ok).map((r) => [s, r])), links = state.skills.reduce((n, s) => n + s.resources.length, 0);
  const moved = state.skills.map((s) => [s, app.trend(s)]).filter(([, t]) => t?.moved).sort(([, a], [, b]) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from)), compared = state.skills.some((s) => app.trend(s)), role = app.role();
  const refresh = async () => { try { await app.post("/api/refresh"); state.refreshing = { step: "Starting", done: 0, total: 1 }; again(); } catch (e) { toast(e.message, true); } };
  const decide = async (x, accept) => {
    if (accept) { d.adding.add(x.id); again(); }
    try { const r = await app.post("/api/proposal", { id: x.id, accept }); if (accept) toast(`${x.name} is on the map with ${r.kept} checked ${r.kept === 1 ? "resource" : "resources"}.`); await app.load(); } catch (e) { toast(e.message, true); }
    d.adding.delete(x.id); if (app.panel === "week") again();
  };
  const list = (way, title) => { const own = moved.filter(([, t]) => t.moved === way).slice(0, 8); return own.length ? [h("h4", { class: `way ${way}` }, title), h("ul.movers", {}, own.map(([s, t]) => h("li", {}, chip(app, s.id), spark(s.trend?.history), h("span", {}, `${pct(t.from)} to `, h("strong", {}, pct(t.to))))))] : null; };
  const toggle = (id, label, note) => h("label.switch", {}, h("input", { type: "checkbox", id: `set-${id}`, checked: market[id], onchange: (e) => app.act("/api/settings", { [id]: e.target.checked }) }), h("i", { "aria-hidden": "true" }), h("span", {}, h("strong", {}, label), note));
  return [
    h("header.tool", {}, h("h2", {}, "This week"), h("p", {}, `What ${role ? `${role.name} jobs` : `${state.map.name} jobs`} ask for, counted again every week in real postings.`)),
    h("section", {}, h("h3", {}, "What moved"),
      moved.length ? [list("up", "Asked for more"), list("down", "Asked for less"), h("p.quiet", {}, `Compared with ${day(moved[0][1].since)}, on the same companies. Only changes that chance does not explain are shown.`)]
        : h("p", {}, compared ? "Nothing moved enough to be sure of it. Small changes are left out, because chance alone can make them." : `This is the first count. The movements appear after the next one, on ${day(market.next)}.`)),
    h("section", {}, h("h3", {}, "New skills"), h("p", {}, "Skills that new postings ask for and the map does not have. You decide which ones get a station."),
      proposals.map((x) => h("article.proposal", { style: { "--c": app.line(x.line).color } }, h("h4", {}, x.name), h("p.quiet", {}, `${app.line(x.line).name}. In ${pct(x.demand.overall)} of postings, at ${x.demand.companies} companies.`), h("p", {}, x.reason), h("ul", {}, x.quotes.map((q) => h("li", {}, h("q", {}, q.text), " ", link(q.url, {}, q.company)))),
        d.adding.has(x.id) ? busy("Writing the lesson…", { id: `adding-${x.id}` }) : h("div.two", {}, ai.ready ? h("button.go", { onclick: () => decide(x, true) }, "Add it to the map") : askAssistant(app, `Add the proposed skill "${x.name}" to the map: write its lesson, then find sources that teach every point of it.`), h("button.plain", { onclick: () => decide(x, false) }, "No thanks")))),
      ai.ready ? h("button.go", { id: "scout", disabled: !!d.working, onclick: () => work(d, "Reading the postings…", again, async () => { const { found } = await app.post("/api/scout"); await app.load(); if (!found) d.error = "Nothing new worth a station this time."; }) }, d.working || "Look now") : proposals.length ? null : askAssistant(app, "Read the recent postings with read_recent_postings and propose the skills that the map does not have yet, with propose_skill."),
      d.error ? h("p.bad", { role: "status" }, d.error) : null),
    h("section", {}, h("h3", {}, "Postings and links"),
      state.stale ? h("p.warn", {}, p.collected ? `The last count was on ${day(p.collected)}, so these numbers are getting old.` : "Nothing has been counted yet.") : null,
      p.collected ? h("p", {}, `Last count: ${day(p.collected)}. ${count(p.count)} postings from ${p.companies} companies, published since ${day(p.since)}. ${links} links on the map.${market.weekly ? ` Next count: ${day(market.next)}.` : ""}`) : null,
      p.failed.length ? h("p.quiet", {}, `These job boards did not answer: ${p.failed.join(", ")}.`) : null,
      run ? [h("p", { id: "step", role: "status" }, run.total > 1 ? `${run.step}, ${run.done} of ${run.total}` : `${run.step}…`), h("progress", { id: "progress", value: run.done, max: Math.max(1, run.total), "aria-label": "Update" })] : h("button.go", { id: "refresh", onclick: refresh }, "Update now"),
      h("p.quiet", {}, "The postings come from the public job boards of technology companies, so they show what those companies ask for, not the whole market.")),
    bad.length ? h("section", {}, h("h3", {}, `Links with a problem (${bad.length})`), h("ul.asks", {}, bad.map(([s, r]) => h("li", {}, chip(app, s.id), h("p", {}, link(r.url, {}, r.title), ` ${r.checked.problem ?? ""}`))))) : null,
    h("section", {}, h("h3", {}, "What runs by itself"),
      toggle("weekly", "Weekly count", "Reads the job boards and opens every link."), toggle("scout", "Look for new skills", ai.ready ? "With each weekly count. About $0.25 of your API key." : "Needs an API key in the .env file."), toggle("daily", "Daily articles", "Claude Code looks for three or four, with your subscription."), toggle("offers", "Fresh offers", "For each job of a profile, once a day, with your subscription."),
      toggle("letter", "The letter from the market", "For each profile, after each new count of the postings."),
      ai.ready ? h("p.quiet", {}, `Spent with the API key since the app started: $${ai.spent.toFixed(2)} of $${ai.cap}.`) : null),
  ].filter(Boolean);
}

export function postingPanel(app, again) {
  const d = draft(app, "posting", () => ({ text: "" })), r = app.posting, group = (title, list) => (list.length ? h("section", {}, h("h3", {}, title), h("ul.asks", {}, list.map((x) => h("li", {}, chip(app, x.id), x.quote ? h("q", {}, x.quote) : null)))) : null), list = r?.skills.filter((x) => app.skill(x.id)) ?? [];
  return [
    h("header.tool", {}, h("h2", {}, "Read a posting"), h("p", {}, "Paste a job offer. The map lights up what it asks for. To see what you already have, open your profile first.")),
    h("form.fields", { onsubmit: (e) => { e.preventDefault(); void work(d, "Reading…", again, async () => { app.posting = await app.post("/api/posting", { text: d.text }); if (app.panel === "posting") app.redraw(); }); } },
      h("label.wide", { for: "posting-text" }, "Job posting", input(d, "text", { id: "posting-text", rows: r ? 4 : 10, maxlength: 40000, placeholder: "Paste the whole posting here" })), h("button.go", { type: "submit", disabled: !!d.working }, d.working || "Read it"), alert(d.error)),
    r ? h("section.verdict", {}, h("h3", {}, r.title), h("p", {}, r.verdict)) : null,
    group("Required", list.filter((x) => x.need === "must")), group("Asked for", list.filter((x) => x.need === "asked")), group("A plus", list.filter((x) => x.need === "plus")),
    r?.notOnMap.length ? h("section", {}, h("h3", {}, "Asked for, not on the map"), h("p", {}, r.notOnMap.join(", "))) : null,
  ].filter(Boolean);
}
