// Fresh offers: published in the last 24 hours, one short list for each job. Nothing passes the rules, nothing is shown.
import { ago, h, icon, link, time, toast } from "./dom.js";
import { alert, busy, draft, names } from "./kit.js";
import { fromOffer } from "./projects.js";

/** All the jobs, or only one of them. */
export function offersPage(app, only) {
  const { openings, state } = app, jobs = openings.jobs.filter((j) => !only || (j.map === only.map && j.job === only.job));
  if (state.database) return [h("p.warn", {}, state.database)];
  if (!app.human()) return [h("div.blank", {}, h("h2", {}, "Offers belong to a person"), h("p", {}, "Open a profile at the top right. Each of its jobs then gets its own offers, every day."))];
  if (!jobs.length) return [h("div.blank", {}, h("h2", {}, "No job to look for yet"), h("p", {}, "Add a job you want, and its offers come here."), h("button.go", { onclick: () => void app.go({ menu: "jobs", id: "add", tab: "" }) }, "Add a job"))];
  const running = jobs.some((j) => j.search?.running), find = async (e) => { e.target.disabled = true; try { await app.post("/api/openings/find", only ? { map: only.map, job: only.job } : { map: "", job: "" }); toast("The search has started. Offers appear here as they are found."); setTimeout(() => void app.loadOpenings().catch(() => {}), 1200); } catch (x) { toast(x.message, true); e.target.disabled = false; } };
  const has = (j) => openings.list.some((o) => o.map === j.map && o.job === j.job), shown = only ? jobs : jobs.filter(has), rest = only ? [] : jobs.filter((j) => !has(j));
  return [h("div.sheet", {},
    h("div.bar", {}, running ? busy("Reading the job sites, then Claude Code looks further. It takes two to five minutes.") : h("p.quiet", {}, state.market.offers ? "The search also runs by itself, once a day." : "The daily search is off."), running ? null : h("button.btn", { id: "find-offers", onclick: find }, icon("magnifying-glass"), only ? "Look for offers" : "Look for all my jobs")),
    shown.map((j) => {
      const list = openings.list.filter((o) => o.map === j.map && o.job === j.job), s = j.search;
      return h("section.for", {}, only ? null : h("h2", {}, j.name),
        list.length ? h("ul.openings", {}, list.map((o) => offer(app, o)))
          : h("p.none", {}, s?.running ? "Looking now." : s?.problem ?? (s ? `Nothing passed all the rules at the last search, ${time(s.day)}. Nothing is shown rather than an offer that does not fit.` : "No search yet for this job.")));
    }),
    rest.length ? h("section.for", {}, h("h2", {}, shown.length ? "Nothing for the other jobs" : running ? "The first offers are on their way" : rest.some((j) => j.search) ? "No offer passed the rules yet" : "No search yet"),
      h("p.none", {}, `${names(rest.map((j) => j.name))}. ${running ? "Each offer appears here as soon as it is found." : rest.some((j) => j.search) ? "Most days have few offers with a salary, fully remote and open to France. The next search is tomorrow, or now with the button." : "Look now, or wait for the daily search."}`),
      [...new Set(rest.map((j) => j.search?.problem).filter(Boolean))].map((x) => h("p.bad", {}, x))) : null)];
}
function offer(app, o) {
  const d = draft(app, `opening ${o.id}`, () => ({ problems: null })), going = !!d.working || app.openings.sending.includes(o.id), both = o.sent.tremplin && o.sent.resume, where = [o.sent.tremplin && "Tremplin", o.sent.resume && "Resume Studio"].filter(Boolean).join(" and ");
  const send = async () => {
    d.working = "yes"; d.error = ""; app.render();
    try { const { problems } = await app.post("/api/opening/send", { id: o.id }); d.error = [problems.tremplin && `Tremplin: ${problems.tremplin}`, problems.resume && `Resume Studio: ${problems.resume}`].filter(Boolean).join(" "); if (!d.error) toast("The offer is in Tremplin and Resume Studio."); } catch (e) { d.error = e.message; }
    d.working = ""; await app.loadOpenings().catch(() => {}); app.render();
  };
  return h("li.opening", {},
    h("div", {}, h("h3", {}, link(o.url, {}, o.title)), h("p.firm", {}, o.company),
      h("p.facts", {}, h("strong", {}, o.salary), h("span", {}, icon("map-pin"), o.place), h("span", {}, icon("clock"), ago(o.posted)), h("span", {}, "From ", link(o.url, {}, o.source)))),
    h("div.does", {}, both ? h("p.sent", { role: "status" }, icon("check-circle"), `In ${where}`) : going ? busy("Claude Code is adding it to your apps…") : h("button.go", { id: `send-${o.id}`, onclick: send }, icon("paper-plane-tilt"), where ? `Send to ${o.sent.tremplin ? "Resume Studio" : "Tremplin"}` : "Send to Tremplin and Resume Studio"),
      fromOffer(app, `fresh:${o.id}`), both || going ? null : h("button.plain", { onclick: async () => { try { await app.post("/api/opening/hide", { id: o.id }); await app.loadOpenings(); } catch (e) { toast(e.message, true); } } }, "Not for me")),
    alert(d.error));
}
