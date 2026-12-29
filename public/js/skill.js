// One station: the lesson, where each point is taught, the teacher, the proof, and who asks for it.
import { api, count, day, h, link, month, pct, prose, spark, streamText, toast } from "./dom.js";
import { explainIt } from "./teachback.js";
import { alert, askAssistant, busy, chip, draft, input, noKey, work } from "./kit.js";

const LEVEL = { 1: "Start here", 2: "Builds on the basics", 3: "Advanced" };
const TYPE = { article: "Article", video: "Video", course: "Course", docs: "Docs" }, VERB = { article: "Read", video: "Watch", course: "Follow", docs: "Read" };

/** The top of a station: its line, its name, and what it is in one sentence. */
export const heading = (l, name, summary, note) => h("header.station", { style: { "--c": l.color, "--on": l.ink } }, h("p.where", {}, h("b", {}, l.number), l.name, note ? h("span", {}, note) : null), h("h2", {}, name), h("p.lead", {}, summary));
/** What a lesson teaches: the same for a station of a field and one of a project. */
export const lessonParts = (lesson) => [
  h("section", {}, h("h3", {}, "Example: ", lesson.example.title), h("p", {}, lesson.example.text), lesson.example.code ? h("pre", { tabindex: 0 }, h("code", {}, lesson.example.code)) : null),
  h("section.pitfall", {}, h("h3", {}, "Common mistake"), h("p", {}, lesson.pitfall)),
  h("section", {}, h("h3", {}, "You know it when you can"), h("ul.check", {}, lesson.check.map((x) => h("li", {}, x)))),
];
/** The two marks a person puts on a station. */
export const markButtons = (is, set) => { const button = (status, label) => h("button", { class: `mark-${status}`, id: `mark-${status}`, "aria-pressed": String(is === status), onclick: () => set(is === status ? "unmarked" : status) }, h("i", { "aria-hidden": "true" }), label); return h("div.marks", { role: "group", "aria-label": "Do you know this?" }, button("known", "I know it"), button("learning", "To learn")); };

export function skillPanel(app) {
  const s = app.skill(app.at.open);
  if (!s) return [];
  const l = app.line(s.line), { lesson } = s, role = app.role(), share = app.share(s), after = app.state.skills.filter((x) => x.prereqs.includes(s.id)), mapped = s.resources.some((r) => r.covers?.length);
  const main = mapped ? s.resources.filter((r) => r.covers?.length && !r.more) : s.resources.filter((r) => !r.more), more = s.resources.filter((r) => !main.includes(r));
  return [
    heading(l, s.name, lesson.summary, LEVEL[s.level]),
    marks(app, s),
    share === null ? null : h("p.asked", {}, h("strong", {}, pct(share)), role ? ` of ${role.name} postings ask for it` : ` of ${app.state.map.name} postings ask for it, at ${s.demand.companies} companies`),
    movement(app, s),
    h("section", {}, h("h3", {}, "What it is"), h("p", {}, lesson.what)),
    h("section", {}, h("h3", {}, "What it is for"), h("p", {}, lesson.why)),
    h("section", {}, h("h3", {}, "What to learn"), mapped ? h("p.quiet", {}, "Each point has its source. The links open at the right place when the browser allows it.") : null,
      h("ol.track", { style: { "--c": l.color, "--on": l.ink } }, lesson.learn.map((x, i) => h("li", {}, h("strong", {}, x), taught(s, i))))),
    ...lessonParts(lesson),
    main.length ? h("section", {}, h("h3", {}, "Learn it from"), h("ul.resources", {}, main.map((r) => resource(r, l)))) : null,
    more.length ? h("section.more", {}, h("h3", {}, "Read more"), h("p.quiet", {}, "To go further once the points above are clear."), h("ul.resources", {}, more.map((r) => resource(r, l)))) : null,
    app.profile() ? proof(app, s) : null,
    app.profile() ? course(app, s) : null,
    explainIt(app, `${app.map}/${s.id}`, s.name, app.profile() && !app.has(s.id) ? () => app.setStatus(s.id, "known") : null),
    teacher(app, s),
    s.prereqs.length || after.length ? h("section", {}, s.prereqs.length ? [h("h3", {}, "Learn first"), h("div.chips", {}, s.prereqs.map((id) => chip(app, id)))] : null, after.length ? [h("h3", {}, "Leads to"), h("div.chips", {}, after.map((x) => chip(app, x.id)))] : null) : null,
    demand(app, s),
  ].filter(Boolean);
}

function marks(app, s) {
  if (!app.profile()) return null; // the general map belongs to nobody
  const is = app.status(s.id), mark = app.mark(s.id);
  if (is === "proven") return h("p.gold", {}, h("i", { "aria-hidden": "true" }), h("span", {}, h("strong", {}, "Proven. "), mark.from === "tremplin" ? "Validated in Tremplin." : "Your project passed its review."));
  return markButtons(is, (status) => app.setStatus(s.id, status));
}
function movement(app, s) {
  const t = app.trend(s), line = spark(s.trend?.history);
  if (!line && !t) return null;
  const text = !t ? "" : t.moved ? `${t.moved === "up" ? "Up" : "Down"} from ${pct(t.from)} to ${pct(t.to)} since ${day(t.since)}.` : `Steady since ${day(t.since)}.`;
  return h("p.moves", { class: `moves ${t?.moved ?? ""}` }, line, h("span", {}, text));
}

/** Opens the page at the words that teach the point, or the video at its time. */
export function placed(r, where) {
  const time = where.match(/\b(?:(\d{1,2}):)?(\d{1,2}):(\d\d)\b/);
  if (r.type === "video") return time ? `${r.url}&t=${Number(time[1] ?? 0) * 3600 + Number(time[2]) * 60 + Number(time[3])}s` : r.url;
  if (r.type === "course" || r.url.includes("#")) return r.url;
  return `${r.url}#:~:text=${encodeURIComponent(where).replace(/-/g, "%2D")}`;
}
function taught(s, point) {
  const list = s.resources.flatMap((r) => (r.checked.ok && !r.more ? (r.covers ?? []).filter((c) => c.point === point).slice(0, 1).map((c) => [r, c]) : []));
  return list.length ? h("ul.taught", {}, list.map(([r, c]) => h("li", {}, link(placed(r, c.where), { class: r.type, title: r.title }, h("b", {}, `${VERB[r.type]} `), h("span", {}, r.by), h("em", {}, c.where))))) : null;
}
/** Pages add the name of their site to the title, and GitHub gives a path. The reader only needs the subject. */
export function shortTitle({ title, type, by }) {
  const file = title.match(/^(?:.*\/)?([^/]+)\/([^/]+)\.md at \S+ · [^/]+\/(.+)$/);
  if (file) { const name = (/^(readme|skill)$/i.test(file[2]) ? file[1] : file[2]).replace(/^\d+-/, "").replaceAll(/[-_]/g, " "); return `${name[0].toUpperCase()}${name.slice(1)} (${file[3].replaceAll("-", " ")})`; }
  if (type === "video") return title;
  for (;;) {
    const cut = Math.max(title.lastIndexOf(" | "), title.lastIndexOf(" - "), title.lastIndexOf(" — ")), end = title.slice(cut + 3);
    if (cut < 10 || !(title[cut + 1] === "|" || end === by || /^(Articles|Documentation|.*\b(Azure|Microsoft|Docs|Documentation|Learn)\b.*)$/.test(end))) return title;
    title = title.slice(0, cut).trim();
  }
}
function resource(r, line) {
  const facts = [
    r.type === "video" && r.minutes ? (r.minutes >= 90 ? `${Math.round(r.minutes / 60)} h` : `${r.minutes} min`) : null, r.views ? `${count(r.views)} views` : null,
    r.rating ? `rated ${r.rating}` : null, r.reviews ? `${count(r.reviews)} reviews` : null, r.updated ? `updated ${month(r.updated)}` : r.published ? month(r.published) : null, r.cost === "paid" ? "paid" : r.cost === "free" && r.type === "course" ? "free" : null,
  ].filter(Boolean).join(", ");
  const how = `Opened and checked ${day(r.checked.on)}${r.checked.how === "browser" ? " in a browser" : ""}. Date from: ${r.checked.dateFrom ?? "the page"}.`, points = [...new Set((r.more ? [] : r.covers ?? []).map((c) => c.point + 1))].sort();
  return h("li", {}, link(r.url, { class: `res ${r.type}` }, h("span.kind", {}, TYPE[r.type]), h("strong", {}, shortTitle(r)), h("span.by", {}, h("b", {}, r.author && r.author !== r.by && r.author.length < 50 ? `${r.author}, ${r.by}` : r.by)), h("span.note", {}, r.note), h("span.facts", {}, facts)),
    points.length ? h("p.points", { style: { "--c": line.color, "--on": line.ink } }, points.length === 1 ? "Teaches point" : "Teaches points", points.map((n) => h("b", {}, n))) : null,
    h("p.proof", {}, r.checked.ok ? how : h("span.bad", {}, `Problem on ${day(r.checked.on)}: ${r.checked.problem ?? "the page did not pass the check."}`)), r.standing ? h("p.proof", {}, r.standing) : null);
}

function demand(app, s) {
  if (!s.demand) return null;
  const mine = app.job(), own = app.aim()?.own ? [[app.aim(), app.share(s)]] : [], rows = [...app.state.roles.map((r) => [r, s.demand.byRole[r.id] ?? 0]), ...own].sort((a, b) => b[1] - a[1]), max = Math.max(0.01, rows[0][1]), list = h("div.postings");
  const show = h("button.plain", { onclick: async () => {
    show.disabled = true;
    try {
      const { list: found } = await api(`/api/skills/${s.id}/postings?${new URLSearchParams({ map: app.map, ...(mine ? { job: mine } : {}), ...(mine && app.person ? { profile: app.person } : {}) })}`), some = found.slice(0, 12);
      list.replaceChildren(h("ul", {}, some.map((p) => h("li", {}, link(p.url, {}, p.title), h("span", {}, `${p.company}, ${month(p.posted)}`)))), found.length > some.length ? h("p.quiet", {}, `The ${some.length} newest of ${found.length}.`) : null);
      show.remove();
    } catch (e) { show.disabled = false; toast(e.message, true); }
  } }, "See the postings that ask for it");
  return h("section", {}, h("h3", {}, "Who asks for it"), h("table.bars", {}, h("tbody", {}, rows.map(([r, n]) => { const way = s.trend?.byRole?.[r.id]?.moved; return h("tr", { class: r.id === mine ? "me" : null }, h("th", { scope: "row" }, r.name), h("td", {}, h("i", { style: { width: `${(n / max) * 100}%` } })), h("td", {}, way ? h("b", { class: `way ${way}` }, way === "up" ? "↑ " : "↓ ") : null, pct(n))); }))), show, list);
}

// The proof: a small project, read in a public repository ------------------------------------------------------------
function proof(app, s) {
  const p = app.profile(), mine = p.proofs[s.id], d = draft(app, `proof ${s.id}`, () => ({ repo: mine?.review?.repo ?? "" })), { ai, apps } = app.state;
  const quietly = () => app.render();
  const brief = (fresh) => work(d, "Writing the project…", quietly, async () => { await app.post("/api/proof/brief", { id: s.id, again: fresh }); await app.load(); });
  if (!mine) return h("section.prove", {}, h("h3", {}, "Prove it"), h("p", {}, "Build one small project. When its code shows every criterion, the station turns gold."), h("button.go", { id: "proof-start", disabled: !!d.working, onclick: () => brief(false) }, d.working || "Give me the project"), alert(d.error));
  const { brief: b, review: r } = mine;
  return h("section.prove", {}, h("h3", {}, "Prove it: ", b.title), h("p", {}, b.goal), h("p", {}, b.build), h("p.quiet", {}, `About ${b.hours} hours.`),
    h("ol.criteria", {}, b.criteria.map((c) => { const x = r?.results.find((y) => y.id === c.id); return h("li", { class: x ? (x.met ? "met" : "unmet") : "" }, h("p", {}, c.text), x ? h("p.quiet", {}, x.note, x.link ? [" ", link(x.link, {}, x.file)] : null) : null); })),
    r ? h("p", {}, h("strong", {}, r.passed ? "Passed. " : "Not there yet. "), r.summary, " ", link(r.repo, {}, "The repository"), `, read ${day(r.on)}.`) : null,
    h("form.fields", { onsubmit: (e) => { e.preventDefault(); if (!ai.ready) return; void work(d, "Reading the repository…", quietly, async () => { const x = await app.post("/api/proof/review", { id: s.id, repo: d.repo }); await app.load(); toast(x.passed ? `${s.name} is proven.` : "The review is ready."); }); } },
      ai.ready ? [h("label.wide", { for: "proof-repo" }, "Public GitHub repository", input(d, "repo", { id: "proof-repo", type: "url", placeholder: "https://github.com/you/project", required: true })), h("button.go", { type: "submit", disabled: !!d.working }, h("span", { id: `reviewing-${s.id}` }, d.working || (r ? "Review it again" : "Review my code")))]
        : h("p.wide", {}, "Without an API key, Claude Code or Codex can read your code and record the review. ", askAssistant(app, `Review my public repository for the station "${s.name}": read get_proof_brief, read the code against every criterion, then call record_proof. Ask me for its address first.`))),
    alert(d.error),
    r?.passed ? (mine.sent ? h("p.quiet", {}, `Sent to Resume Studio on ${day(mine.sent)}. The facts wait there for your approval.`) : apps.resume ? h("button.plain", { onclick: () => app.act("/api/resume/proof", { id: s.id }, "Sent. Approve the facts in Resume Studio.") }, "Add it to Resume Studio") : askAssistant(app, `Add the repository ${r.repo} to my evidence in Resume Studio with import_github_evidence. It proves "${s.name}".`)) : null,
    h("button.plain", { disabled: !!d.working, onclick: () => brief(true) }, "Give me another project"));
}
function course(app, s) {
  const d = draft(app, `course ${s.id}`);
  return h("section", {}, h("h3", {}, "Learn it in Tremplin"), h("p", {}, "This station as a one-week course: its sources, a practice task, the mini-project and a quiz. It arrives as a draft that you approve there."),
    d.sent ? h("p.quiet", {}, "Sent. The draft waits in Tremplin.") : app.state.apps.tremplin ? h("button.go", { id: "course", onclick: async (e) => { e.target.disabled = true; if (await app.act("/api/tremplin/course", { id: s.id }, "The course waits in Tremplin.")) d.sent = true; e.target.disabled = false; app.render(); } }, "Create the course")
      : askAssistant(app, `Make a Tremplin course for the station "${s.name}": call course_for_skill, pass its goal to learning_write_goal, then its program to program_write_program.`));
}

// The teacher keeps its conversation while the page is open, even when the data changes around it --------------------
const rooms = new Map();
function teacher(app, s) {
  const key = `${app.map}|${app.person}|${s.id}`;
  if (rooms.has(key)) return rooms.get(key);
  const talk = h("div.talk", { "aria-live": "polite" }), history = [], room = h("section.teacher");
  let working = false;
  const lock = (on) => { working = on; for (const b of room.querySelectorAll("button.way, .ask button")) b.disabled = on; };
  async function say(label, path, body) {
    if (working) return;
    if (!app.state.ai.ready) { talk.replaceChildren(noKey()); return; }
    lock(true);
    const out = h("div.answer", {}, busy("Thinking…"));
    talk.append(h("p.asked-this", {}, label), out);
    out.scrollIntoView({ block: "nearest" });
    let text = "";
    try {
      await streamText(path, { map: app.map, ...body }, (t) => { text = t; out.replaceChildren(...prose(t)); });
      history.push({ role: "user", content: label }, { role: "assistant", content: text });
    } catch (e) { out.append(h("p.bad", {}, e.message)); if (!text) out.querySelector(".busy")?.remove(); }
    lock(false);
  }
  async function test() {
    if (working) return;
    if (!app.state.ai.ready) { talk.replaceChildren(noKey()); return; }
    lock(true);
    const out = h("div.quiz", {}, busy("Writing three questions…"));
    talk.append(h("p.asked-this", {}, "Test me"), out);
    try { const { questions } = await app.post("/api/quiz", { id: s.id }); out.replaceChildren(...quizItems(app, s, questions)); }
    catch (e) { out.replaceChildren(h("p.bad", {}, e.message)); }
    lock(false);
  }
  const way = (id, label) => h("button.way", { onclick: () => say(label, "/api/explain", { id: s.id, way: id }) }, label);
  const field = h("textarea", { id: `ask-${s.id}`, rows: 2, maxlength: 2000, placeholder: "Ask about this skill", "aria-label": "Ask about this skill" });
  const send = () => { const q = field.value.trim(); if (!q || working) return; if (app.state.ai.ready) field.value = ""; void say(q, "/api/ask", { id: s.id, question: q, history: history.slice(-8) }); };
  field.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  room.append(h("h3", {}, "Ask the teacher"), h("div.ways", {}, way("simpler", "Explain it more simply"), way("code", "Show me code"), way("job", "Show it on the job"), way("deeper", "Go deeper"), h("button.way.test", { onclick: test }, "Test me")), talk, h("div.ask", {}, field, h("button", { onclick: send }, "Ask")));
  rooms.set(key, room);
  return room;
}
function quizItems(app, s, questions) {
  let done = 0, right = 0;
  const end = h("div.score", { "aria-live": "polite" });
  return [...questions.map((q, n) => {
    const because = h("p.because", { hidden: true }, q.because);
    const options = q.options.map((o, i) => h("button.option", { onclick: () => {
      options.forEach((b, k) => { b.disabled = true; if (k === q.right) b.classList.add("right"); });
      if (i === q.right) right++; else options[i].classList.add("wrong");
      because.hidden = false; because.prepend(h("strong", {}, i === q.right ? "Right. " : "Not quite. "));
      if (++done === questions.length) end.append(h("p", {}, h("strong", {}, `${right} of ${questions.length}. `), right === questions.length ? "You can use this skill." : "Read the explanations, then try again with new questions."),
        !app.profile() || app.has(s.id) ? "" : right === questions.length ? h("button.go", { onclick: () => app.setStatus(s.id, "known") }, "Mark as known") : h("button.go", { onclick: () => app.setStatus(s.id, "learning") }, "Mark as to learn"));
    } }, o));
    return h("fieldset", {}, h("legend", {}, `Question ${n + 1}`), h("p", {}, q.situation), h("p", {}, h("strong", {}, q.question)), options, because);
  }), end];
}
