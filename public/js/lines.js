// The same network, one line at a time: the view a phone starts with.
import { $, h, pct } from "./dom.js";

export function drawLines(root, app) {
  if (root.hidden) return;
  const { state } = app, lit = app.lit(), numbers = new Map(app.stops().map((id, i) => [id, i + 1])), next = app.stops().find((id) => !app.has(id));
  const top = root.scrollTop;
  root.replaceChildren(h("div.strips", {}, state.lines.map((l) => {
    const { number, color, ink } = app.line(l.id), all = state.skills.filter((s) => s.line === l.id), on = lit ? all.filter((s) => lit.has(s.id)) : all;
    return h("section.strip", { id: `line-${l.id}`, style: { "--c": color, "--on": ink }, "aria-labelledby": `name-${l.id}` },
      h("header", {}, h("b", { "aria-hidden": "true" }, number), h("div", {}, h("h2", { id: `name-${l.id}` }, l.name), h("p", {}, l.about))),
      h("ol", {}, all.map((s) => {
        const stops = !lit || lit.has(s.id), share = app.share(s), is = app.status(s.id), way = app.trend(s)?.moved;
        return h("li", { class: ["halt", is, stops ? "" : "skipped", s.id === app.selected ? "here" : "", s.id === next ? "next" : ""].filter(Boolean).join(" ") },
          h("button.open", { onclick: () => app.open("skill", s.id) }, h("i.mark", { "aria-hidden": "true" }, numbers.has(s.id) ? h("small", {}, numbers.get(s.id)) : null), h("span", {}, h("strong", {}, s.name), stops ? h("span.about", {}, s.lesson.summary) : null, h("span.sr", {}, ({ proven: " Proven.", known: " Known.", learning: " To learn." })[is] ?? "")),
            share === null ? null : h("em", { title: "Share of postings that ask for it" }, way ? h("i.way", { class: `way ${way}`, title: `Asked for ${way === "up" ? "more" : "less"} than before` }, way === "up" ? "↑" : "↓") : null, pct(share))));
      })),
      lit && !on.length ? h("p.none", {}, "This line is rarely asked for here.") : null);
  })));
  root.scrollTop = top;
}
