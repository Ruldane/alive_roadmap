// The letter from the market: once a week, what employers ask for more or less, and what it changes for you.
import { day, h, pct } from "./dom.js";
import { alert, draft, names, slow, work } from "./kit.js";

export const letterOf = (app) => app.letters.letters.find((l) => `letter-${l.id}` === app.at.id);
export const isLetter = (id) => /^letter(-\d+)?$/.test(id);
/** The newest letter, while it has not been opened. */
export const newLetter = (app) => { const l = app.letters.letters[0]; return l && app.always.get(`letter.${app.person}`) !== String(l.id) ? l : null; };
export const aboutLetter = (app) => { const l = letterOf(app); return l ? `What employers ask for more or less than on ${day(l.since)}, and what it changes for you.` : "Once a week: what employers ask for more or less, and what it changes for your jobs and projects."; };

const place = (app, key) => { const [map, open] = key.split("/"); void app.go({ menu: "maps", map, open, tab: "" }); };
const WAY = { up: "Asked for more", down: "Asked for less" };
export function letterPage(app) {
  const l = letterOf(app), all = app.letters, d = draft(app, "letter"), again = app.render;
  const write = () => void work(d, "Writing…", again, async () => { const { id } = await app.post("/api/letter"); await app.loadLetters(); await app.go({ menu: "articles", id: `letter-${id}` }, { replace: true }); });
  if (!l) return [h("div.blank", {}, !all.used ? [h("h2", {}, "A letter is about your jobs and projects"), h("p", {}, "Add one first. The letter comes with the weekly count."), h("button.go", { onclick: () => void app.go({ menu: "jobs", map: app.map, id: "add" }) }, "Add a job")]
    : all.ready ? [h("h2", {}, "Your first letter can be written"), h("p", {}, "Two counts of the postings are there to compare."), h("button.go", { id: "write-letter", disabled: !!d.working, onclick: write }, d.working || "Write it now"), slow(app, d), alert(d.error)]
      : [h("h2", {}, "The first letter is not written yet"), h("p", {}, `It compares two counts of the job postings, a week apart at least. ${all.next ? `The next count is on ${day(all.next)}. The letter comes with it.` : ""}`)])];
  if (l === all.letters[0]) app.always.set(`letter.${app.person}`, String(l.id));
  const fact = (f) => h("li", { class: f.way }, h("button", { onclick: () => place(app, f.key) }, h("h3", {}, f.name), h("p.moves", {}, f.changes.map((c) => h("span", {}, `${pct(c.from)} to `, h("b", {}, pct(c.to)), ` of ${c.of}`)))),
    h("p", {}, l.notes[f.key] ?? (f.goals.length ? `${f.known ? "You know it already. " : ""}Needed for ${names(f.goals)}.` : f.known ? "You know it already." : "None of your jobs or projects needs it.")));
  const part = (way) => { const list = l.facts.filter((f) => f.way === way); return list.length ? h("section", {}, h("h2", { class: `way ${way}` }, WAY[way]), h("ul.moved-list", {}, list.map(fact))) : null; }, next = l.next && l.facts.find((f) => f.key === l.next.key);
  return [h("article.sheet.narrow.letter", {}, h("p.lead", {}, l.opening),
    next ? h("div.first-look", {}, h("h2", {}, `Look at ${next.name} first`), h("p", {}, l.next.why), h("button.go", { onclick: () => place(app, next.key) }, "Open the station")) : null,
    part("up"), part("down"),
    h("p.quiet", {}, `Counted on the same companies as on ${day(l.since)}. Only changes that chance does not explain are here.${l.by === "claude" ? " The sentences are by Claude, the numbers by the app." : ""}`),
    l === all.letters[0] && l.facts.length && l.by === "app" ? h("div.two", {}, h("button.btn", { id: "write-letter", disabled: !!d.working, onclick: write }, d.working || "Ask Claude to write it")) : null, slow(app, d), alert(d.error))];
}
