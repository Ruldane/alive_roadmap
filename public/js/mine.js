// One person: the jobs they go to and their routes, the offers they keep, their profile.
import { count, day, h, icon, link, time, toast } from "./dom.js";
import { alert, askAssistant, chip, draft, forget, input, names, work } from "./kit.js";

/** The jobs of the map, to tick. Those the person already has are left out. */
const jobs = (app, d, again) => { const have = new Set(app.profile()?.jobs.map((x) => x.id)), left = app.state.roles.filter((r) => !have.has(r.id)); return left.length ? h("ul.jobs", {}, left.map((r) => h("li", {}, h("label.switch.checkbox", {}, h("input", { type: "checkbox", id: `take-${r.id}`, checked: d.jobs.has(r.id), onchange: (e) => { if (e.target.checked) d.jobs.add(r.id); else d.jobs.delete(r.id); again(); } }), h("i", { "aria-hidden": "true" }), h("span", {}, h("strong", {}, r.name), r.also), h("em", {}, count(r.postings)))))) : null; };
const hours = (d, id) => h("label.short", { for: id }, "Hours a week", input(d, "hours", { id, type: "number", min: 1, max: 80, required: true }));

// Adding a job -------------------------------------------------------------------------------------------------------
/** A job lives on a map. The chosen field opens its map, so that its real postings can say what the job asks for. */
const fields = (app) => h("div.pick", { role: "group", "aria-label": "Field" }, app.state.maps.map((m) => h("button", { "aria-pressed": String(m.id === app.map), type: "button", onclick: () => void app.go({ map: m.id, id: "add" }) }, m.name)));
const goTo = (app, id) => void app.go({ menu: "jobs", map: app.map, id, tab: "" });
/** The first job of a person on this map: it starts their roadmap here. */
export function startPage(app, again) {
  const me = app.human();
  if (!me) return [h("div.blank", {}, h("h2", {}, "Open a profile first"), h("p", {}, app.state.database ?? "Jobs you go to belong to a person. Choose one at the top right, or create one."))];
  const d = draft(app, "start", () => ({ jobs: new Set(), hours: 8 }));
  return [h("div.sheet.narrow", {}, fields(app), h("form.fields", { onsubmit: (e) => { e.preventDefault(); void work(d, "Adding…", again, async () => { const [first] = d.jobs; await app.post("/api/profile/new", { name: me.name, jobs: [...d.jobs], hoursPerWeek: d.hours }); forget(app, "start"); await app.load(); void app.loadOpenings(); goTo(app, first ?? "add"); }); } },
    h("div.wide", {}, h("h2", {}, `Jobs of the ${app.state.map.name} map`), h("p.quiet", {}, "Tick one or several. The number is how many real postings were read."), jobs(app, d, again)), hours(d, "start-hours"), h("button.go", { type: "submit", disabled: !!d.working || !d.jobs.size }, d.working || (d.jobs.size > 1 ? `Add these ${d.jobs.size} jobs` : "Add this job")), alert(d.error)))];
}
const quoted = (list) => names(list.slice(0, 3).map((x) => `“${x}”`));
/** A job of the map, ticked, or another one by its name. The postings decide if it belongs here. */
export function jobPage(app, again) {
  const { map: at, postings } = app.state, d = draft(app, "job", () => ({ jobs: new Set(), name: "", found: null })), list = jobs(app, d, again), n = d.jobs.size, x = d.found?.here;
  const add = (what) => work(d, "Adding…", again, async () => { const { added } = await app.post("/api/job/add", { jobs: what }); forget(app, "job"); await app.load(); void app.loadOpenings(); goTo(app, added[0]); toast(added.length === 1 ? "The job is added, with its route." : `${added.length} jobs are added, each with its route.`); });
  return [h("div.sheet.narrow", {}, fields(app),
    list ? h("section", {}, h("h2", {}, `Jobs of the ${at.name} map`), h("p.quiet", {}, "The number is how many real postings were read."), list, h("button.go", { disabled: !n || !!d.working, onclick: () => add([...d.jobs]) }, d.working || (n > 1 ? `Add these ${n} jobs` : "Add this job"))) : h("p", {}, "You already have every job of this map."),
    h("section", {}, h("h2", {}, "Another job"), h("form.fields.flush", { onsubmit: (e) => { e.preventDefault(); void work(d, "Looking…", again, async () => { d.found = null; d.found = { name: d.name.trim(), ...await app.post("/api/job/find", { name: d.name }) }; }); } },
      h("label.wide", { for: "job-name" }, "Its name, in English", input(d, "name", { id: "job-name", minlength: 2, maxlength: 60, required: true, placeholder: "Full-Stack Developer" })), h("button.btn", { type: "submit", disabled: !!d.working }, "Look for it"), alert(d.error)),
      x ? h("div.found", { role: "status" },
        h("h3", {}, x.fits ? `${d.found.name} fits this map` : `${d.found.name} does not fit this map`),
        h("p", {}, x.postings ? `${x.postings} of the ${count(postings.count)} postings read here have this title, at ${x.companies} ${x.companies === 1 ? "company" : "companies"}${x.fits ? "" : ". That is too few to say what the job asks for"}. For example: ${quoted(x.examples)}.` : `None of the ${count(postings.count)} postings read here has this title.`),
        x.fits ? h("button.go", { disabled: !!d.working, onclick: () => add([d.found.name]) }, d.working || "Add this job")
          : d.found.elsewhere.length ? [h("p", {}, "It belongs on another map:"), h("div.two", {}, d.found.elsewhere.map((y) => h("button.btn", { onclick: () => void app.go({ map: y.map, id: "add" }) }, `${y.field}, ${y.postings} postings`)))]
          : h("p", {}, "No other map has it either. If you want to learn for it anyway, make it a project.")) : null))];
}

// The route ----------------------------------------------------------------------------------------------------------
/** A list of stations in the order to learn them, with the week each one starts. Used for a job and for a project. */
export function journey(app, list, perWeek, open) {
  const done = (x) => ["known", "proven"].includes(x.status), next = list.find((x) => !done(x));
  let spent = 0;
  return h("ol.stops", {}, list.map((x) => {
    const week = Math.floor(spent / perWeek) + 1;
    if (!done(x)) spent += x.hours;
    return h("li", { class: [x.status, x === next ? "next" : "", x.id === app.at.open ? "here" : ""].filter(Boolean).join(" "), style: { "--c": x.line.color } }, h("button", { onclick: () => open(x.id) }, h("strong", {}, x.name), h("em", {}, x.status === "proven" ? "Proven" : done(x) ? "Known" : `Week ${week}, ${x.hours} h`), h("span", {}, x.why), x.note ? h("small", {}, x.note) : null));
  }));
}
export function routePage(app) {
  const { route } = app.aim() ?? {};
  if (!route) return [h("div.blank", {}, h("h2", {}, "Nothing left on this route"), h("p", {}, "You already know what this job asks for often."))];
  const list = route.stops.flatMap((x) => { const s = app.skill(x.skill); return s ? [{ id: s.id, name: s.name, why: x.why, hours: x.hours, status: app.status(s.id), line: app.line(s.line) }] : []; });
  return [h("div.sheet.narrow", {}, h("p.lead", {}, route.summary), journey(app, list, route.hoursPerWeek, (id) => app.open("skill", id)), h("p.quiet", {}, route.by === "claude" ? "Hours are Claude's estimate." : "Hours are a rough estimate by level."))];
}
/** Plans the route again, or removes the job. */
export function planPanel(app, again) {
  const p = app.profile(), x = app.aim(), { ai } = app.state;
  if (!p || !x) return [];
  const d = draft(app, `job ${x.id}`, () => ({ hours: x.route?.hoursPerWeek ?? p.hoursPerWeek, about: p.about, sure: false }));
  return [
    h("header.tool", {}, h("h2", {}, "Plan the route again"), h("p", {}, `${x.name} is counted in ${count(x.postings)} real postings at ${x.companies} companies.${x.own && x.examples.length ? ` For example: ${quoted(x.examples)}.` : ""}`)),
    h("form.fields", { onsubmit: (e) => { e.preventDefault(); void work(d, "Planning…", again, async () => { await app.post("/api/route", { from: "job", job: x.id, hoursPerWeek: d.hours, ...(ai.ready ? { about: d.about } : {}) }); await app.load(); toast("The route is planned again."); }); } },
      hours(d, "route-hours"),
      ai.ready ? h("label.wide", { for: "route-about" }, "About you (optional)", input(d, "about", { id: "route-about", rows: 4, maxlength: 1500, placeholder: "For example: backend developer for five years, never trained a model" })) : h("p.quiet.wide", {}, "Without an API key, the route follows how often the job asks for each skill. Claude Code can also plan it around you. ", askAssistant(app, `Plan my route to ${x.name} with plan_job, after reading get_profile.`)),
      h("button.go", { type: "submit", disabled: !!d.working }, d.working || "Plan it"), alert(d.error)),
    h("section", {}, h("h3", {}, "Remove this job"), h("p", {}, "The route goes away. What you know is kept."), d.sure ? h("div.two", {}, h("button.go.danger", { onclick: async () => { if (await app.act("/api/job/remove", { id: x.id }, "The job is removed. What you know is kept.")) { forget(app, `job ${x.id}`); void app.loadOpenings(); app.close(); } } }, "Remove it"), h("button.btn", { onclick: () => { d.sure = false; again(); } }, "Keep it")) : h("button.btn", { onclick: () => { d.sure = true; again(); } }, "Remove…")),
  ];
}

// Offers the person brought here -------------------------------------------------------------------------------------
export function keptPage(app, again) {
  const p = app.profile();
  if (!p) return [h("div.blank", {}, h("h2", {}, `No roadmap on the ${app.state.map.name} map yet`), h("p", {}, "Add a job of this field first. An offer is compared with what you know there."), h("button.go", { onclick: () => void app.go({ menu: "jobs", map: app.map, id: "add", tab: "" }) }, "Add a job"))];
  const d = draft(app, "offers", () => ({ text: "", title: "", company: "" })), one = p.offers.find((o) => o.id === app.at.open), all = () => void app.go({ open: "" });
  const real = (o) => o.skills.filter((s) => app.skill(s.id)), have = (o) => real(o).filter((s) => app.has(s.id)), open = p.offers.filter((o) => o.open), best = p.best.filter((b) => app.skill(b.skill) && !app.has(b.skill)).slice(0, 4);
  const fit = (o) => h("span.fit", { role: "img", "aria-label": `${have(o).length} of ${real(o).length} skills` }, real(o).map((s) => h("i", { class: app.has(s.id) ? "yes" : s.need === "plus" ? "plus" : "" })));
  if (one) {
    const gaps = real(one).filter((s) => !app.has(s.id)), group = (title, list) => (list.length ? h("section", {}, h("h2", {}, title), h("ul.asks", {}, list.map((x) => h("li", {}, chip(app, x.id), x.quote ? h("q", {}, x.quote) : null)))) : null);
    return [h("div.sheet.narrow", {},
      h("button.plain.back", { onclick: all }, icon("arrow-left"), "All offers"), h("h2.big", {}, one.title), h("p", {}, [one.company, one.stage, `added ${day(one.added)}`].filter(Boolean).join(", "), ". ", one.url ? link(one.url, {}, "Open the posting") : null),
      h("section", {}, h("p.sum", {}, h("strong", {}, `You have ${have(one).length} of the ${real(one).length} skills it asks for.`)), fit(one), one.verdict ? h("p", {}, one.verdict) : null,
        gaps.some((g) => app.status(g.id) === "unmarked") ? h("button.btn", { onclick: async () => { for (const x of gaps.filter((g) => g.need !== "plus" && app.status(g.id) === "unmarked")) await app.setStatus(x.id, "learning"); toast("The missing skills are marked as to learn."); } }, "Mark what is missing as to learn") : null, one.open && real(one).length ? h("div.two", {}, fromOffer(app, `kept:${app.map}:${one.id}`)) : null),
      group("You still need", gaps.filter((x) => x.need !== "plus")), group("A plus you do not have", gaps.filter((x) => x.need === "plus")), group("You already have", have(one)),
      one.notOnMap.length ? h("section", {}, h("h2", {}, "Asked for, not on the map"), h("p", {}, one.notOnMap.join(", "))) : null,
      h("div.two", {}, h("button.btn", { onclick: () => app.act("/api/offer", { id: one.id, open: !one.open }) }, one.open ? "This one is over" : "Open it again"), h("button.btn", { onclick: async () => { if (await app.act("/api/offer", { id: one.id, remove: true }, "The offer is gone from this profile.")) all(); } }, icon("trash"), "Remove it")))];
  }
  return [h("div.sheet.narrow", {},
    p.offers.length ? h("section", {}, h("ul.offers", {}, [...p.offers].sort((a, b) => Number(b.open) - Number(a.open)).map((o) => h("li", { class: o.open ? "" : "over" }, h("button", { onclick: () => void app.go({ open: o.id }) }, h("strong", {}, o.title), h("em", {}, `${have(o).length}/${real(o).length}`), h("span", {}, [o.company, o.open ? "" : "over"].filter(Boolean).join(", ")), fit(o)))))) : null,
    best.length ? h("section", {}, h("h2", {}, "Learn this next"), h("p.quiet", {}, "The skills that bring you closest to most of your open offers."), h("ol.best", {}, best.map((b) => { const s = app.skill(b.skill); return h("li", {}, chip(app, s.id), h("span", {}, `Asked by ${b.asked} of your ${open.length} open ${open.length === 1 ? "offer" : "offers"}${b.completes ? `, and the last skill missing for ${b.completes}` : ""}.`)); }))) : null,
    h("section", {}, h("h2", {}, "Add an offer"), h("form.fields.flush", { onsubmit: (e) => { e.preventDefault(); void work(d, "Reading…", again, async () => { const r = await app.post("/api/posting", { text: d.text, title: d.title, company: d.company }); forget(app, "offers"); await app.load(); void app.go({ open: r.offer }); }); } },
      h("label", { for: "offer-title" }, "Job title (optional)", input(d, "title", { id: "offer-title", maxlength: 160 })), h("label", { for: "offer-company" }, "Company (optional)", input(d, "company", { id: "offer-company", maxlength: 80 })),
      h("label.wide", { for: "offer-text" }, "The whole posting", input(d, "text", { id: "offer-text", rows: 6, maxlength: 40000, required: true })), h("button.go", { type: "submit", disabled: !!d.working }, d.working || "Read it and keep it"), alert(d.error))),
    h("section", {}, h("h2", {}, "From Resume Studio"), h("p", {}, "Your applications there can come here, to be compared with what you know.", p.synced.resume ? ` Last read on ${day(p.synced.resume)}.` : ""),
      app.state.apps.resume ? h("button.btn", { id: "take-offers", onclick: (e) => { e.target.disabled = true; void app.act("/api/resume/offers", {}, (r) => `${r.added} new, ${r.updated} refreshed${r.empty ? `, ${r.empty} with no skill of this map` : ""}.`).then(() => { e.target.disabled = false; }); } }, "Bring in my applications")
        : askAssistant(app, "Read my applications in Resume Studio, then give them to import_offers.")))];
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
    h("section", {}, h("h3", {}, "Jobs"), h("p", {}, p.jobs.length ? `${p.name} goes to ${names(p.jobs.map((x) => x.name))}.` : "No job yet."), h("button.btn", { onclick: () => void app.go({ menu: "jobs", map: app.map, id: "add", tab: "" }) }, icon("plus"), "Add a job")),
    inStep(app, p),
    h("section", {}, h("h3", {}, "Levels from Tremplin"), h("p", {}, app.human()?.linked ? "A skill with the same name as a station fills it in by itself. These have another name: say which ones are right, once." : "What Tremplin knows about your skills can fill this map. A level only goes up, and you confirm each match."),
      p.waiting.length ? h("div.waiting", {}, h("p", {}, h("strong", {}, `${p.waiting.length} to confirm`)), h("ul", {}, p.waiting.map((x) => h("li", {}, h("label.switch.checkbox", {}, h("input", { type: "checkbox", checked: w.yes.has(x.name), onchange: (e) => { if (e.target.checked) w.yes.add(x.name); else w.yes.delete(x.name); } }), h("i", { "aria-hidden": "true" }), h("span", {}, h("strong", {}, x.name), `is ${app.skill(x.skill)?.name ?? x.skill}, ${level[x.level]?.toLowerCase()}`))))),
        h("div.two", {}, h("button.go", { onclick: () => app.act("/api/levels/answer", { yes: p.waiting.filter((x) => w.yes.has(x.name)).map((x) => x.name), shown: p.waiting.map((x) => x.name) }, (r) => `${r.raised} ${r.raised === 1 ? "station" : "stations"} filled in.`) }, "Confirm the ticked ones"), h("button.plain", { onclick: () => { p.waiting.forEach((x) => w.yes.add(x.name)); again(); } }, "Tick all"))) : null,
      p.synced.tremplin ? h("p.quiet", {}, `Last read on ${day(p.synced.tremplin)}.`) : null,
      apps.tremplin ? h("button.btn", { id: "take-levels", onclick: (e) => { e.target.disabled = true; void app.act("/api/tremplin/levels", {}, "Tremplin's levels are read.").then(() => { e.target.disabled = false; }); } }, "Read my levels") : askAssistant(app, "Read my skill levels in Tremplin with skills_get_graph, then give them to import_levels.")),
    h("section", {}, h("h3", {}, "Delete this profile"),
      d.leaving ? h("form.fields.flush", { onsubmit: async (e) => { e.preventDefault(); if (await app.act("/api/person/delete", { confirm: d.confirm }, `${p.name}'s profile is deleted.`)) void app.setPerson(""); } },
        h("p", {}, `This removes ${p.name} and their roadmaps from every map.`), h("label.wide", { for: "me-confirm" }, `Type "${p.name}" to confirm`, input(d, "confirm", { id: "me-confirm", autocomplete: "off" })), h("div.wide.two", {}, h("button.go.danger", { type: "submit" }, "Delete it"), h("button.plain", { type: "button", onclick: () => { d.leaving = false; again(); } }, "Keep it")))
        : h("button.btn", { onclick: () => { d.leaving = true; again(); } }, icon("trash"), "Delete…")),
  ].filter(Boolean);
}
