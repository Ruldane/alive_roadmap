// One person on one map: their roadmaps (jobs, projects), their offers, their profile.
import { count, day, h, link, time, toast } from "./dom.js";
import { alert, askAssistant, chip, draft, forget, input, names, work } from "./kit.js";

/** The jobs of the map, to tick. Those the person already has are left out. */
const jobs = (app, d, again) => { const have = new Set(app.profile()?.jobs.map((x) => x.id)), left = app.state.roles.filter((r) => !have.has(r.id)); return left.length ? h("ul.jobs", {}, left.map((r) => h("li", {}, h("label.switch.checkbox", {}, h("input", { type: "checkbox", id: `take-${r.id}`, checked: d.jobs.has(r.id), onchange: (e) => { if (e.target.checked) d.jobs.add(r.id); else d.jobs.delete(r.id); again(); } }), h("i", { "aria-hidden": "true" }), h("span", {}, h("strong", {}, r.name), r.also), h("em", {}, count(r.postings)))))) : null; };
const hours = (d, id) => h("label.short", { for: id }, "Hours a week", input(d, "hours", { id, type: "number", min: 1, max: 80, required: true }));

// The first roadmap of a person on this map -------------------------------------------------------------------------
export function startPanel(app, again) {
  const me = app.human();
  if (!me || app.profile()) return [];
  const d = draft(app, "start", () => ({ jobs: new Set(), hours: 8 }));
  return [
    h("header.tool", {}, h("h2", {}, `${me.name} on the ${app.state.map.name} map`), h("p", {}, "No roadmap here yet. Start one: what you mark, your projects and your offers will stay in this profile, and the general map stays as it is.")),
    h("form.fields", { onsubmit: (e) => { e.preventDefault(); void work(d, "Starting…", again, async () => { await app.post("/api/profile/new", { name: me.name, jobs: [...d.jobs], hoursPerWeek: d.hours }); await app.load(); app.setRoad(app.firstRoad()); app.open(d.jobs.size ? "route" : "job"); }); } },
      h("div.wide", {}, h("h3", {}, "Jobs you are going to"), h("p.quiet", {}, "Tick one or several. You can add others later. The number is how many real postings were read."), jobs(app, d, again)), hours(d, "start-hours"), h("button.go", { type: "submit", disabled: !!d.working }, d.working || "Start this roadmap"), alert(d.error)),
  ];
}

// Roadmaps -----------------------------------------------------------------------------------------------------------
function shelf(app, here) {
  const p = app.profile(), left = (stops) => stops.filter((x) => app.skill(x.skill) && !app.has(x.skill)).length;
  const row = (road, title, stops) => { const all = stops?.length ?? 0, to = all ? left(stops) : 0; return h("button.road", { "aria-current": here === road ? "true" : null, onclick: () => { app.setRoad(road); app.open("route"); } }, h("strong", {}, title), h("em", {}, all ? (to ? `${all - to}/${all}` : "Done") : ""), h("i", { "aria-hidden": "true", style: { "--part": all ? (all - to) / all : 0 } })); };
  const add = (id, text, click) => h("button.road.new", { "aria-current": here === id ? "true" : null, onclick: click }, h("strong", {}, text));
  return h("div.shelf", {},
    h("div", { role: "group", "aria-label": "Jobs" }, h("h3", {}, "Jobs"), p.jobs.map((x) => row(`job:${x.id}`, x.name, x.route?.stops)), p.offersRoute ? row("offers", "My open offers", p.offersRoute.stops) : null, add("add", "+ Add a job", () => app.open("job"))),
    h("div", { role: "group", "aria-label": "Projects" }, h("h3", {}, "Projects"), p.projects.map((x) => row(`project:${x.id}`, x.name, x.stops)), add("new", "+ New project", () => newProject(app))));
}
const top = (text) => h("header.tool", {}, h("h2", {}, "Your roadmaps"), text ? h("p", {}, text) : null);
const quoted = (list) => names(list.slice(0, 3).map((x) => `“${x}”`));
/** Where the numbers of a job come from. For a job the person added, some titles show what was counted. */
const counted = (x) => h("p.quiet", {}, `Counted in ${count(x.postings)} real postings at ${x.companies} companies.`, x.own && x.examples.length ? ` For example: ${quoted(x.examples)}.` : "");
export function routePanel(app, again) {
  const p = app.profile(), project = app.project(), aim = app.aim();
  if (!p) return [];
  if (project) return projectView(app, project, again);
  if (aim) return aimView(app, aim, again);
  if (app.road === "offers" && p.offersRoute) return [top(), shelf(app, "offers"), stops(app, p.offersRoute, "To your open offers"),
    h("section", {}, h("div.two", {}, h("button.plain", { onclick: () => app.act("/api/route", { from: "offers", hoursPerWeek: p.hoursPerWeek }, "The route follows your open offers.") }, "Plan it again"), h("button.plain", { onclick: () => app.act("/api/offers/route/clear", {}, "The route is gone. What you know is kept.") }, "Remove it")))];
  return [top("One for each job you want, and one for each project you want to build. They share what you already know."), shelf(app, "")];
}
function aimView(app, x, again) {
  const p = app.profile(), { ai } = app.state, d = draft(app, `job ${x.id}`, () => ({ hours: x.route?.hoursPerWeek ?? p.hoursPerWeek, about: p.about, sure: false }));
  return [
    top(), shelf(app, `job:${x.id}`),
    x.route ? stops(app, x.route, `To ${x.name}`) : h("section", {}, h("h3", {}, `To ${x.name}`), h("p", {}, "You already know what this job asks for often.")),
    h("section", {}, h("h3", {}, "Plan it again"), counted(x), h("form.fields.flush", { onsubmit: (e) => { e.preventDefault(); void work(d, "Planning…", again, async () => { await app.post("/api/route", { from: "job", job: x.id, hoursPerWeek: d.hours, ...(ai.ready ? { about: d.about } : {}) }); await app.load(); }); } },
      hours(d, "route-hours"),
      ai.ready ? h("label.wide", { for: "route-about" }, "About you (optional)", input(d, "about", { id: "route-about", rows: 3, maxlength: 1500, placeholder: "For example: backend developer for five years, never trained a model" })) : h("p.quiet.wide", {}, "Without an API key, the route follows how often the job asks for each skill. Claude Code can also plan it around you. ", askAssistant(app, `Plan my route to ${x.name} with plan_job, after reading get_profile.`)),
      h("div.wide.two", {}, h("button.go", { type: "submit", disabled: !!d.working }, d.working || "Plan it"),
        d.sure ? [h("button.plain.bad", { type: "button", onclick: async () => { if (await app.act("/api/job/remove", { id: x.id }, "The job is removed. What you know is kept.")) { forget(app, `job ${x.id}`); app.open("route"); } } }, "Yes, remove this job"), h("button.plain", { type: "button", onclick: () => { d.sure = false; again(); } }, "Keep it")] : h("button.plain", { type: "button", onclick: () => { d.sure = true; again(); } }, "Remove this job")), alert(d.error))),
  ];
}
/** A job of the map, ticked, or another one by its name. The postings decide if it belongs here. */
export function jobPanel(app, again) {
  if (!app.profile()) return [];
  const { map: at, postings } = app.state, d = draft(app, "job", () => ({ jobs: new Set(), name: "", found: null })), list = jobs(app, d, again), n = d.jobs.size, x = d.found?.here;
  const add = (what) => work(d, "Adding…", again, async () => { const { added } = await app.post("/api/job/add", { jobs: what }); forget(app, "job"); await app.load(); app.setRoad(`job:${added[0]}`); app.open("route"); toast(added.length === 1 ? "The job is on your roadmap." : `${added.length} jobs are on your roadmap.`); });
  return [
    h("header.tool", {}, h("h2", {}, "Add a job"), h("p", {}, `A job belongs on the ${at.name} map when real postings here ask for it.`)), shelf(app, "add"),
    list ? h("section", {}, h("h3", {}, "Jobs of this map"), list, h("button.go", { disabled: !n || !!d.working, onclick: () => add([...d.jobs]) }, d.working || (n > 1 ? `Add these ${n} jobs` : "Add this job"))) : null,
    h("section", {}, h("h3", {}, "Another job"), h("form.fields.flush", { onsubmit: (e) => { e.preventDefault(); void work(d, "Looking…", again, async () => { d.found = null; d.found = { name: d.name.trim(), ...await app.post("/api/job/find", { name: d.name }) }; }); } },
      h("label", { for: "job-name" }, "Its name, in English", input(d, "name", { id: "job-name", minlength: 2, maxlength: 60, required: true, placeholder: "Full-Stack Developer" })), h("button.plain", { type: "submit", disabled: !!d.working }, "Look for it"), alert(d.error)),
      x ? h("div.found", { class: `found ${x.fits ? "yes" : "no"}`, role: "status" },
        h("strong", {}, x.fits ? `${d.found.name} fits this map` : `${d.found.name} does not fit this map`),
        h("p", {}, x.postings ? `${x.postings} of the ${count(postings.count)} postings read here have this title, at ${x.companies} ${x.companies === 1 ? "company" : "companies"}${x.fits ? "" : ". That is too few to say what the job asks for"}. For example: ${quoted(x.examples)}.` : `None of the ${count(postings.count)} postings read here has this title.`),
        x.fits ? h("button.go", { disabled: !!d.working, onclick: () => add([d.found.name]) }, d.working || "Add this job")
          : d.found.elsewhere.length ? [h("p", {}, "It belongs on another map:"), h("div.two", {}, d.found.elsewhere.map((y) => h("button.plain", { onclick: () => app.go({ map: y.map }) }, `${y.field}, ${y.postings} postings`)))]
          : h("p", {}, "No other map has it either. Another field needs a map of its own.")) : null),
  ].filter(Boolean);
}
function projectView(app, x, again) {
  const d = draft(app, `project ${x.id}`, () => ({ sure: false }));
  return [
    top(), shelf(app, `project:${x.id}`),
    stops(app, x, x.name),
    x.missing.length ? h("section", {}, h("h3", {}, "Also needed, not on this map"), h("p", {}, x.missing.join(", "))) : null,
    h("section", {}, h("h3", {}, "The project"), h("p.said", {}, x.description), x.by === "words" ? h("p.quiet", {}, "Planned from the words of the description. Claude Code can read the whole project and plan it better. ", askAssistant(app, `Plan my project "${x.name}" again with plan_project, after reading its description in get_profile.`)) : null,
      h("div.two", {}, h("button.plain", { onclick: () => { app.open("project"); edit(app, x); } }, "Change it"),
        d.sure ? [h("button.plain.bad", { onclick: async () => { if (await app.act("/api/project/delete", { id: x.id }, "The project is deleted. What you know is kept.")) { app.open("route"); } } }, "Yes, delete this project"), h("button.plain", { onclick: () => { d.sure = false; again(); } }, "Keep it")] : h("button.plain", { onclick: () => { d.sure = true; again(); } }, "Delete it"))),
  ].filter(Boolean);
}
const fresh = (app) => ({ id: "", name: "", description: "", hours: app.profile().hoursPerWeek });
function edit(app, x) { Object.assign(draft(app, "project", () => fresh(app)), { id: x.id, name: x.name, description: x.description, hours: x.hoursPerWeek, error: "" }); app.render(); }
/** Opens an empty form, but keeps what was already typed for a new project. */
export function newProject(app) { if (draft(app, "project", () => fresh(app)).id) forget(app, "project"); app.open("project"); }
export function projectPanel(app, again) {
  if (!app.profile()) return [];
  const d = draft(app, "project", () => fresh(app));
  return [
    h("header.tool", {}, h("h2", {}, d.id ? "Change the project" : "A roadmap for a project"), h("p", {}, "Explain what you want to build. You get the stations it needs, in the order to learn them, and daily articles chosen for it.")),
    d.id ? null : shelf(app, "new"),
    h("form.fields", { onsubmit: (e) => { e.preventDefault(); void work(d, "Planning…", again, async () => {
      const x = await app.post("/api/project", { name: d.name, description: d.description, hoursPerWeek: d.hours, ...(d.id ? { id: d.id } : {}) });
      forget(app, "project"); await app.load(); app.setRoad(`project:${x.id}`); app.open("route");
    }); } },
      h("label", { for: "project-name" }, "Name", input(d, "name", { id: "project-name", maxlength: 60, required: true, placeholder: "Support assistant" })), hours(d, "project-hours"),
      h("label.wide", { for: "project-text" }, "What it does, for whom, and with what", input(d, "description", { id: "project-text", rows: 7, maxlength: 4000, required: true, placeholder: "For example: an assistant that answers customer questions from our help pages, knows when it is not sure, and runs on our own servers." })),
      app.state.ai.ready ? null : h("p.quiet", {}, "Without an API key, the stations are found from the techniques and tools you name. Claude Code can also plan it. ", askAssistant(app, "Ask me about the project I want to build, then plan it with plan_project.")),
      h("div.wide.two", {}, h("button.go", { type: "submit", disabled: !!d.working }, d.working || (d.id ? "Plan it again" : "Make the roadmap")), d.id ? h("button.plain", { type: "button", onclick: () => { forget(app, "project"); app.open("route"); } }, "Cancel") : null), alert(d.error)),
  ].filter(Boolean);
}
function stops(app, route, title) {
  const list = route.stops.filter((x) => app.skill(x.skill)), left = list.filter((x) => !app.has(x.skill)), total = left.reduce((n, x) => n + x.hours, 0), weeks = Math.ceil(total / route.hoursPerWeek), next = left[0]?.skill;
  let spent = 0;
  return h("section.journey", {}, h("h3", {}, title), h("p", {}, route.summary),
    h("div.done", { role: "img", "aria-label": `${list.length - left.length} of ${list.length} stops done` }, list.map((x) => h("i", { class: app.status(x.skill), style: { "--c": app.line(app.skill(x.skill).line).color } }))),
    h("p.sum", {}, left.length ? [h("strong", {}, `${left.length} ${left.length === 1 ? "stop" : "stops"} left`), `, about ${total} hours: ${weeks} ${weeks === 1 ? "week" : "weeks"} at ${route.hoursPerWeek} hours a week. ${route.by === "claude" ? "Hours are Claude's estimate." : "Hours are a rough estimate by level."}`] : h("strong", {}, "You have reached the end of this route.")),
    h("ol.stops", {}, list.map((x) => {
      const s = app.skill(x.skill), is = app.status(s.id), done = app.has(s.id), week = Math.floor(spent / route.hoursPerWeek) + 1;
      if (!done) spent += x.hours;
      return h("li", { class: [is, x.skill === next ? "next" : ""].filter(Boolean).join(" "), style: { "--c": app.line(s.line).color } }, h("button", { onclick: () => app.open("skill", x.skill) }, h("strong", {}, s.name), h("span", {}, x.why), h("em", {}, is === "proven" ? "Proven" : done ? "Known" : `Week ${week}, ${x.hours} h`)));
    })));
}

// Offers -------------------------------------------------------------------------------------------------------------
export function offersPanel(app, again) {
  const p = app.profile();
  if (!p) return [];
  const d = draft(app, "offers", () => ({ text: "", title: "", company: "" })), one = p.offers.find((o) => o.id === app.offer);
  const real = (o) => o.skills.filter((s) => app.skill(s.id)), have = (o) => real(o).filter((s) => app.has(s.id)), open = p.offers.filter((o) => o.open), best = p.best.filter((b) => app.skill(b.skill) && !app.has(b.skill)).slice(0, 4);
  const bar = (o) => h("span.fit", { role: "img", "aria-label": `${have(o).length} of ${real(o).length} skills` }, real(o).map((s) => h("i", { class: app.has(s.id) ? "yes" : s.need === "plus" ? "plus" : "" })));
  if (one) {
    const gaps = real(one).filter((s) => !app.has(s.id)), group = (title, list) => (list.length ? h("section", {}, h("h3", {}, title), h("ul.asks", {}, list.map((x) => h("li", {}, chip(app, x.id), x.quote ? h("q", {}, x.quote) : null)))) : null);
    return [
      h("header.tool", {}, h("button.plain", { onclick: () => app.open("offers") }, "← All offers"), h("h2", {}, one.title), h("p", {}, [one.company, one.stage, `added ${day(one.added)}`].filter(Boolean).join(", "), ". ", one.url ? link(one.url, {}, "Open the posting") : null)),
      h("section.verdict", {}, h("p.sum", {}, h("strong", {}, `You have ${have(one).length} of the ${real(one).length} skills it asks for.`)), bar(one), one.verdict ? h("p", {}, one.verdict) : null,
        gaps.some((g) => app.status(g.id) === "unmarked") ? h("button.plain", { onclick: async () => { for (const x of gaps.filter((g) => g.need !== "plus" && app.status(g.id) === "unmarked")) await app.setStatus(x.id, "learning"); toast("The missing skills are marked as to learn."); } }, "Mark what is missing as to learn") : null),
      group("You still need", gaps.filter((x) => x.need !== "plus")), group("A plus you do not have", gaps.filter((x) => x.need === "plus")), group("You already have", have(one)),
      one.notOnMap.length ? h("section", {}, h("h3", {}, "Asked for, not on the map"), h("p", {}, one.notOnMap.join(", "))) : null,
      h("section", {}, h("div.two", {}, h("button.plain", { onclick: () => app.act("/api/offer", { id: one.id, open: !one.open }) }, one.open ? "This one is over" : "Open it again"), h("button.plain", { onclick: async () => { if (await app.act("/api/offer", { id: one.id, remove: true }, "The offer is gone from this profile.")) app.open("offers"); } }, "Remove it"))),
    ].filter(Boolean);
  }
  return [
    h("header.tool", {}, h("h2", {}, "Offers"), h("p", {}, "The jobs you are looking at, and the one skill that brings you closest to most of them.")),
    best.length ? h("section.best", {}, h("h3", {}, "Learn this next"), h("ol", {}, best.map((b, i) => { const s = app.skill(b.skill); return h("li", { class: i ? "" : "first", style: { "--c": app.line(s.line).color } }, h("button", { onclick: () => app.open("skill", s.id) }, h("strong", {}, s.name), h("span", {}, `Asked by ${b.asked} of your ${open.length} open ${open.length === 1 ? "offer" : "offers"}${b.completes ? `, and the last skill missing for ${b.completes}` : ""}.`))); }))) : null,
    p.offers.length ? h("section", {}, h("h3", {}, "Your offers"), h("ul.offers", {}, [...p.offers].sort((a, b) => Number(b.open) - Number(a.open)).map((o) => h("li", { class: o.open ? "" : "over" }, h("button", { onclick: () => app.open("offers", o.id) }, h("strong", {}, o.title), h("span", {}, [o.company, o.open ? "" : "over"].filter(Boolean).join(", ")), bar(o), h("em", {}, `${have(o).length}/${real(o).length}`)))))) : null,
    open.length ? h("section", {}, h("button.plain", { onclick: async () => { if (await app.act("/api/route", { from: "offers", hoursPerWeek: p.hoursPerWeek }, "The route follows your open offers.")) { app.setRoad("offers"); app.open("route"); } } }, p.offersRoute ? "Plan the route to my open offers again" : "Plan a route to my open offers")) : null,
    h("section", {}, h("h3", {}, "Add an offer"), h("form.fields.flush", { onsubmit: (e) => { e.preventDefault(); void work(d, "Reading…", again, async () => { const r = await app.post("/api/posting", { text: d.text, title: d.title, company: d.company }); forget(app, "offers"); await app.load(); app.open("offers", r.offer); }); } },
      h("label", { for: "offer-title" }, "Job title", input(d, "title", { id: "offer-title", maxlength: 160, placeholder: "Optional" })), h("label.short", { for: "offer-company" }, "Company", input(d, "company", { id: "offer-company", maxlength: 80 })),
      h("label.wide", { for: "offer-text" }, "The posting", input(d, "text", { id: "offer-text", rows: 6, maxlength: 40000, required: true, placeholder: "Paste the whole posting here" })), h("button.go", { type: "submit", disabled: !!d.working }, d.working || "Read it and keep it"), alert(d.error))),
    h("section", {}, h("h3", {}, "From Resume Studio"), p.synced.resume ? h("p.quiet", {}, `Last read on ${day(p.synced.resume)}.`) : null,
      app.state.apps.resume ? h("button.go", { id: "take-offers", onclick: (e) => { e.target.disabled = true; void app.act("/api/resume/offers", {}, (r) => `${r.added} new, ${r.updated} refreshed${r.empty ? `, ${r.empty} with no skill of this map` : ""}.`).then(() => { e.target.disabled = false; }); } }, "Bring in my applications")
        : askAssistant(app, "Read my applications in Resume Studio, then give them to import_offers.")),
  ].filter(Boolean);
}

// The three apps -----------------------------------------------------------------------------------------------------
function inStep(app, p) {
  const { apps } = app.state, linked = app.human()?.linked, off = [["Tremplin", "TREMPLIN_TOKEN", apps.tremplin], ["Resume Studio", "RESUME_STUDIO_TOKEN", apps.resume]].filter((x) => !x[2]), n = p.unsent.length;
  return h("section.instep", {}, h("h3", {}, "Tremplin and Resume Studio"),
    h("label.switch", {}, h("input", { type: "checkbox", id: "link-apps", checked: linked, onchange: (e) => void app.act("/api/link", { on: e.target.checked }) }), h("i", { "aria-hidden": "true" }), h("span", {}, h("strong", {}, "Keep the three apps in step"), "What you learn in Tremplin fills your maps. What you mark as known here goes to Tremplin and Resume Studio, where it waits for your approval. Tremplin keeps a request for one day.")),
    linked && n ? h("p", {}, h("strong", {}, `${n} to send: `), p.unsent.slice(0, 6).join(", "), n > 6 ? ` and ${n - 6} more.` : ".") : null,
    linked && p.unanswered.length ? h("div.waiting", {}, h("p", {}, h("strong", {}, "Not confirmed in Tremplin")), h("p.quiet", {}, "Tremplin drops a request after a day. Send it again and approve it there under \"To confirm\", or leave it."),
      h("ul", {}, p.unanswered.map((id) => h("li", {}, h("strong", {}, app.skill(id)?.name ?? id), h("div.two", {}, h("button.plain", { onclick: () => app.act("/api/sync/answer", { id, again: true }, "It goes again in a minute.") }, "Send again"), h("button.plain", { onclick: () => app.act("/api/sync/answer", { id, again: false }) }, "Leave it")))))) : null,
    linked && !off.length ? h("p.quiet", {}, apps.at ? `${time(apps.at)}: ${apps.news}` : "The first exchange starts in a moment.", apps.relayed ? " Claude Code carries the messages, every three hours and a minute after you mark something." : "") : null,
    linked && off.length ? h("p.quiet", {}, `${names(off.map((x) => x[0]))} ${off.length > 1 ? "are" : "is"} not connected yet. Install Claude Code and connect it to both apps, or create a token there, write it in the .env file after ${names(off.map((x) => x[1]))}, and restart the app. Until then, Claude Code can do it.`) : null,
    linked ? h("div.two", {}, off.length < 2 ? h("button.plain", { id: "sync-now", onclick: async (e) => { e.target.disabled = true; e.target.textContent = apps.relayed ? "Working, about half a minute…" : "Working…"; await app.act("/api/sync", {}, (r) => r.news); e.target.disabled = false; e.target.textContent = "Do it now"; } }, "Do it now") : null,
      off.length ? askAssistant(app, "Put Tremplin, Resume Studio and my roadmap in step: read my levels with skills_get_graph and memory_list_items (tag skills-map) and give them to import_levels, then send what get_unsent lists with the tools of these two apps, and note it with mark_sent.") : null) : null);
}

// Profile ------------------------------------------------------------------------------------------------------------
export function profilePanel(app, again) {
  const p = app.profile();
  if (!p) return [];
  const { skills, apps } = app.state, d = draft(app, "profile", () => ({ name: p.name, hours: p.hoursPerWeek, about: p.about, leaving: false, confirm: "" }));
  const n = (is) => skills.filter((s) => app.status(s.id) === is).length, w = draft(app, "waiting", () => ({ yes: new Set(), seen: new Set() }));
  for (const x of p.waiting) if (!w.seen.has(x.name)) { w.seen.add(x.name); if (x.sure) w.yes.add(x.name); }
  const level = { known: "Known", learning: "To learn", proven: "Proven" };
  return [
    h("header.tool", {}, h("h2", {}, p.name), h("p", {}, `On the ${app.state.map.name} map since ${day(p.created)}.`)),
    h("section.tally", {}, [["proven", "Proven"], ["known", "Known"], ["learning", "To learn"]].map(([is, label]) => h("p", { class: is }, h("i", { "aria-hidden": "true" }), h("strong", {}, n(is)), label))),
    h("form.fields", { onsubmit: (e) => { e.preventDefault(); void work(d, "Saving…", again, async () => { if (d.name.trim() !== p.name) await app.post("/api/person/rename", { name: d.name }); await app.post("/api/profile/edit", { changes: { hoursPerWeek: d.hours, about: d.about } }); await app.load(); toast("Saved."); }); } },
      h("label", { for: "me-name" }, "Name", input(d, "name", { id: "me-name", maxlength: 40, required: true })), hours(d, "me-hours"),
      h("label.wide", { for: "me-about" }, "About you", input(d, "about", { id: "me-about", rows: 3, maxlength: 1500, placeholder: "What you have done so far. It helps to plan your roadmaps." })), h("button.go", { type: "submit", disabled: !!d.working }, d.working || "Save"), alert(d.error)),
    h("section", {}, h("h3", {}, "Jobs"), h("p", {}, p.jobs.length ? `${p.name} goes to ${names(p.jobs.map((x) => x.name))}.` : "No job yet."), h("div.two", {}, h("button.plain", { onclick: () => app.open("job") }, "Add a job"), p.jobs.length ? h("button.plain", { onclick: () => app.open("route") }, "See the roadmaps") : null)),
    inStep(app, p),
    h("section", {}, h("h3", {}, "Levels from Tremplin"), h("p", {}, app.human()?.linked ? "A skill with the same name as a station fills it in by itself. These have another name: say which ones are right, once." : "What Tremplin knows about your skills can fill this map. A level only goes up, and you confirm each match."),
      p.waiting.length ? h("div.waiting", {}, h("p", {}, h("strong", {}, `${p.waiting.length} to confirm`)), h("ul", {}, p.waiting.map((x) => h("li", {}, h("label.switch.checkbox", {}, h("input", { type: "checkbox", checked: w.yes.has(x.name), onchange: (e) => { if (e.target.checked) w.yes.add(x.name); else w.yes.delete(x.name); } }), h("i", { "aria-hidden": "true" }), h("span", {}, h("strong", {}, x.name), `is ${app.skill(x.skill)?.name ?? x.skill}, ${level[x.level]?.toLowerCase()}`))))),
        h("div.two", {}, h("button.go", { onclick: () => app.act("/api/levels/answer", { yes: p.waiting.filter((x) => w.yes.has(x.name)).map((x) => x.name), shown: p.waiting.map((x) => x.name) }, (r) => `${r.raised} ${r.raised === 1 ? "station" : "stations"} filled in.`) }, "Confirm the ticked ones"), h("button.plain", { onclick: () => { p.waiting.forEach((x) => w.yes.add(x.name)); again(); } }, "Tick all"))) : null,
      p.synced.tremplin ? h("p.quiet", {}, `Last read on ${day(p.synced.tremplin)}.`) : null,
      apps.tremplin ? h("button.go", { id: "take-levels", onclick: (e) => { e.target.disabled = true; void app.act("/api/tremplin/levels", {}, "Tremplin's levels are read.").then(() => { e.target.disabled = false; }); } }, "Read my levels") : askAssistant(app, "Read my skill levels in Tremplin with skills_get_graph, then give them to import_levels.")),
    h("section", {}, h("h3", {}, "Delete this profile"),
      d.leaving ? h("form.fields.flush", { onsubmit: async (e) => { e.preventDefault(); if (await app.act("/api/person/delete", { confirm: d.confirm }, `${p.name}'s profile is deleted.`)) void app.go({ person: "" }); } },
        h("p", {}, `This removes ${p.name} and their roadmaps from every map.`), h("label.wide", { for: "me-confirm" }, `Type "${p.name}" to confirm`, input(d, "confirm", { id: "me-confirm", autocomplete: "off" })), h("div.wide.two", {}, h("button.go.danger", { type: "submit" }, "Delete it"), h("button.plain", { type: "button", onclick: () => { d.leaving = false; again(); } }, "Keep it")))
        : h("button.plain", { onclick: () => { d.leaving = true; again(); } }, "Delete…")),
  ].filter(Boolean);
}
