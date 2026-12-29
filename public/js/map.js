import { $, h, icon, s } from "./dom.js";
import { FONT, layout, LEADING, river as bank } from "./net.js";

const svg = $("#net"), world = s("g", { class: "world" }), calm = matchMedia("(prefers-reduced-motion: reduce)");
svg.append(world);
let plan = null, view = { x: 0, y: 0, k: 1 }, moved = false, touched = false, onPick = () => {};
const el = { station: new Map(), route: new Map(), track: new Map() };
export const setPick = (fn) => (onPick = fn);

const apply = () => { world.setAttribute("transform", `translate(${view.x} ${view.y}) scale(${view.k})`); svg.classList.toggle("far", view.k < 0.36); };
function limit() {
  const r = svg.getBoundingClientRect(), b = plan.box, pad = 160;
  view.k = Math.min(2.4, Math.max(Math.min(r.width / b.w, r.height / b.h) * 0.85, view.k));
  view.x = Math.min(r.width - pad - b.x * view.k, Math.max(pad - (b.x + b.w) * view.k, view.x));
  view.y = Math.min(r.height - pad - b.y * view.k, Math.max(pad - (b.y + b.h) * view.k, view.y));
}
let flight;
function fly(to, ms = 420) {
  cancelAnimationFrame(flight);
  const from = { ...view }, start = performance.now();
  if (calm.matches || document.hidden || ms === 0) { view = to; limit(); apply(); return; }
  const step = (now) => {
    const t = Math.min(1, (now - start) / ms), e = 1 - (1 - t) ** 3;
    view = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k + (to.k - from.k) * e };
    apply();
    if (t < 1) flight = requestAnimationFrame(step);
  };
  flight = requestAnimationFrame(step);
}
export function fit(ms) {
  if (!plan) return;
  const r = svg.getBoundingClientRect(), b = plan.box;
  if (!r.width) return;
  // On a tall narrow screen the whole map would be unreadable: start on the left, at a readable size.
  const k = Math.max(Math.min((r.width - 24) / b.w, (r.height - 20) / b.h), innerWidth < 1000 ? 0.42 : 0);
  touched = false;
  fly({ k, x: k * b.w > r.width ? 10 - b.x * k : (r.width - b.w * k) / 2 - b.x * k, y: (r.height - b.h * k) / 2 - b.y * k }, ms);
}
function zoom(by, cx, cy, ms = 0) {
  const r = svg.getBoundingClientRect();
  cx ??= r.width / 2; cy ??= r.height / 2;
  const k = Math.min(2.4, Math.max(0.2, view.k * by)), f = k / view.k;
  touched = true;
  fly({ k, x: cx - (cx - view.x) * f, y: cy - (cy - view.y) * f }, ms);
}
let visiting = false;
/** Closing a station brings the whole map back, unless the reader has moved around. */
export function back() { if (visiting) fit(); visiting = false; }
export function show(id) {
  const p = plan?.stations.find((x) => x.id === id), r = svg.getBoundingClientRect();
  if (!p || !r.width) return;
  const k = Math.max(view.k, r.width < 700 ? 0.55 : 0.62), b = plan.box;
  // Centre the station, but do not show half a screen of nothing beside the map.
  const place = (want, size, from, length) => (length * k + 40 < size ? (size - length * k) / 2 - from * k : Math.min(20 - from * k, Math.max(size - 20 - (from + length) * k, want)));
  if (!touched) visiting = true;
  touched = true;
  fly({ k, x: place(r.width / 2 - p.x * k, r.width, b.x, b.w), y: place(r.height / 2 - p.y * k, r.height, b.y, b.h) });
}

export function draw(state) {
  const map = state.map.id;
  plan = layout(state.lines, state.skills, map);
  el.station.clear(); el.route.clear(); el.track.clear();
  const words = map === "ai" ? [["31%", "Building products, north bank"], ["53%", "Running systems and models, south bank"]] : [];
  const river = s("g", { class: "river", "aria-hidden": true }, map === "project" ? null : [s("path", { d: bank(map) }), s("path", { id: "bank", d: bank(map, 8), class: "bank" })],
    words.map(([startOffset, textContent]) => s("text", {}, Object.assign(s("textPath", { href: "#bank", startOffset }), { textContent }))));
  const tracks = s("g", { class: "tracks" }), lit = s("g", { class: "lit" }), needs = s("g", { class: "needs", id: "needs" }), signs = s("g", { class: "signs" }), stops = s("g", { class: "stops" });
  for (const t of plan.tracks) {
    tracks.append(s("path", { d: t.d, class: "case" }));
    const line = s("path", { d: t.d, class: "track", stroke: t.color, style: { "--len": t.length } }), glow = s("path", { d: t.d, class: "track on", stroke: t.color });
    tracks.append(line); lit.append(glow);
    el.track.set(t.id, { line, glow, t });
    const { x, y, w } = t.sign;
    signs.append(s("g", { class: "sign", "data-line": t.id }, s("rect", { x, y, width: w, height: 44, rx: 8, fill: t.color }), s("circle", { cx: x + 24, cy: y + 22, r: 15, fill: t.ink === "#fff" ? "#fff" : "#14203a" }),
      Object.assign(s("text", { x: x + 24, y: y + 30, "text-anchor": "middle", class: "num", fill: t.ink === "#fff" ? t.color : "#fff" }), { textContent: t.number }), Object.assign(s("text", { x: x + 50, y: y + 31, fill: t.ink }), { textContent: t.name })));
  }
  const skills = new Map(state.skills.map((x) => [x.id, x]));
  for (const p of plan.stations) {
    const t = el.track.get(p.line).t, l = p.label, anchor = l.side.includes("r") ? "start" : l.side.includes("l") ? "end" : "middle", tx = anchor === "start" ? l.x1 : anchor === "end" ? l.x2 : p.x;
    const text = s("text", { class: "name", "text-anchor": anchor, "font-size": FONT }, l.rows.map((row, i) => Object.assign(s("tspan", { x: tx, y: l.y1 + LEADING * i + 23 }), { textContent: row })));
    const g = s("g", { class: "stop", tabindex: 0, role: "button", "data-id": p.id, style: { "--c": t.color, "--on": t.ink, "--i": p.i } },
      s("rect", { x: Math.min(l.x1, p.x - 24), y: Math.min(l.y1, p.y - 24), width: Math.max(l.x2, p.x + 24) - Math.min(l.x1, p.x - 24), height: Math.max(l.y2, p.y + 24) - Math.min(l.y1, p.y - 24), class: "area" }),
      s("g", { transform: `translate(${p.x} ${p.y})` }, s("g", { class: "mark" }, s("circle", { r: 32, class: "halo" }), s("circle", { r: 17, class: "ring" }), s("circle", { r: 6.5, class: "dot" }), s("path", { d: "M-7 .5 L-2 6 L7.5 -5.5", class: "tick" }), s("g", { class: "move", transform: `translate(${p.flag[0]} ${p.flag[1]})` }, s("circle", { r: 12.5 }), s("path", { d: "M0 6.5 V-6 M-5.2 -1 L0 -6.4 L5.2 -1" })), s("g", { class: "flag", transform: `translate(${p.flag[0]} ${p.flag[1]}) scale(.82)` }, s("circle", { r: 17 }), s("text", { y: 7, "text-anchor": "middle" })))), text);
    stops.append(g);
    el.station.set(p.id, { g, p, skill: skills.get(p.id) });
  }
  world.replaceChildren(river, tracks, lit, needs, signs, stops);
}

/** Colours the map for the chosen job, line, posting or route. `lit` is null when everything is lit. */
export function paint(state, { lit, share, selected, route, onlyLine, status, has, trend, personal, asked }) {
  const byId = new Map(state.skills.map((x) => [x.id, x])), on = (id) => (!lit || lit.has(id)) && (!onlyLine || byId.get(id)?.line === onlyLine);
  svg.classList.toggle("filtered", !!lit || !!onlyLine);
  const numbers = new Map((route ?? []).map((r, i) => [r, i + 1])), next = (route ?? []).find((id) => !has(id));
  for (const [id, { g }] of el.station) {
    const k = byId.get(id);
    if (!k) continue;
    const is = status(id), way = trend(k)?.moved, size = 0.8 + Math.min(1, Math.sqrt((share(k) ?? 0) / 0.6)) * 0.62;
    g.setAttribute("class", ["stop", is, way ? `moved ${way}` : "", on(id) ? "" : "dim", id === selected ? "here" : "", numbers.has(id) ? "planned" : "", id === next ? "next" : ""].filter(Boolean).join(" "));
    g.style.setProperty("--size", size.toFixed(3));
    g.setAttribute("aria-label", `${k.name}. ${personal ? { proven: "Proven. ", known: "Known. ", learning: "To learn. ", unmarked: "Not marked. " }[is] : ""}${way ? `Asked for ${way === "up" ? "more" : "less"} than before. ` : ""}${asked ? `Asked for in ${Math.round((share(k) ?? 0) * 100)}% of postings.` : ""}${numbers.has(id) ? ` Stop ${numbers.get(id)} of your route.` : ""}`);
    g.querySelector(".flag text").textContent = numbers.get(id) ?? "";
  }
  for (const [id, { line, glow, t }] of el.track) {
    // Between two neighbouring lit stations the line keeps its colour.
    let dash = "0", at = 0;
    if (lit || onlyLine) for (let i = 0; i < t.stations.length - 1; i++) {
      const [a, b] = [t.stations[i], t.stations[i + 1]];
      if (on(a.id) && on(b.id)) { dash += ` ${a.at - at} ${b.at - a.at}`; at = b.at; }
    }
    line.classList.toggle("dim", !!lit || (!!onlyLine && onlyLine !== id));
    glow.style.strokeDasharray = `${dash} ${t.length * 2}`;
    glow.style.display = dash === "0" ? "none" : "";
  }
  const group = $("#needs"), me = plan.stations.find((x) => x.id === selected), pos = new Map(plan.stations.map((x) => [x.id, x]));
  group.replaceChildren(...(me ? [...byId.get(selected).prereqs.map((p) => [pos.get(p), me]), ...state.skills.filter((x) => x.prereqs.includes(selected)).map((x) => [me, pos.get(x.id)])] : []).filter(([a, b]) => a && b).map(([a, b]) => {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, bend = Math.min(130, Math.hypot(b.x - a.x, b.y - a.y) * 0.18);
    return s("path", { d: `M${a.x} ${a.y} Q${mx + bend * Math.sign(b.y - a.y || 1)} ${my - bend} ${b.x} ${b.y}`, class: b === me ? "before" : "after" });
  }));
}
export function flash(ids) { for (const id of ids) { const g = el.station.get(id)?.g; if (g) { g.classList.remove("fresh"); g.getBoundingClientRect(); g.classList.add("fresh"); } } }
export function reveal() { if (!calm.matches && !document.hidden) { svg.classList.add("reveal"); setTimeout(() => svg.classList.remove("reveal"), 2400); } }

// Moving around ------------------------------------------------------------------------------------------------------
const fingers = new Map();
let pinch = 0;
svg.addEventListener("pointerdown", (e) => { if (e.button) return; cancelAnimationFrame(flight); visiting = false; fingers.set(e.pointerId, [e.clientX, e.clientY]); moved = false; pinch = 0; });
window.addEventListener("pointermove", (e) => {
  const before = fingers.get(e.pointerId);
  if (!before) return;
  const dx = e.clientX - before[0], dy = e.clientY - before[1];
  if (!moved && fingers.size === 1 && Math.hypot(dx, dy) < 5) return;
  if (!moved) { moved = true; svg.classList.add("drag"); }
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  touched = true;
  if (fingers.size === 1) { view.x += dx; view.y += dy; }
  else {
    const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), r = svg.getBoundingClientRect(), cx = (a[0] + b[0]) / 2 - r.left, cy = (a[1] + b[1]) / 2 - r.top;
    if (pinch) { const k = Math.min(2.4, Math.max(0.2, view.k * d / pinch)), f = k / view.k; view = { k, x: cx - (cx - view.x) * f + dx / 2, y: cy - (cy - view.y) * f + dy / 2 }; }
    pinch = d;
  }
  limit(); apply();
});
for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, (e) => { fingers.delete(e.pointerId); pinch = 0; if (!fingers.size) svg.classList.remove("drag"); });
svg.addEventListener("wheel", (e) => {
  e.preventDefault(); visiting = false;
  const r = svg.getBoundingClientRect();
  if (e.ctrlKey || !e.deltaX && Math.abs(e.deltaY) >= 50) zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0014)), e.clientX - r.left, e.clientY - r.top);
  else { cancelAnimationFrame(flight); view.x -= e.deltaX; view.y -= e.deltaY; touched = true; }
  limit(); apply();
}, { passive: false });
svg.addEventListener("click", (e) => { if (moved) return; onPick(e.target.closest(".stop")?.dataset.id ?? null); });
svg.addEventListener("keydown", (e) => { const id = e.target.closest?.(".stop")?.dataset.id; if (id && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onPick(id); } });
svg.addEventListener("focusin", (e) => { const id = e.target.closest?.(".stop")?.dataset.id, p = id && el.station.get(id)?.p; if (!p || !e.target.matches(":focus-visible")) return; const r = svg.getBoundingClientRect(), x = p.x * view.k + view.x, y = p.y * view.k + view.y; if (x < 60 || y < 60 || x > r.width - 60 || y > r.height - 60) show(id); });
$(".zoom").append(h("button", { "data-zoom": "out", "aria-label": "Zoom out" }, icon("minus")), h("button", { "data-zoom": "in", "aria-label": "Zoom in" }, icon("plus")), h("button", { "data-zoom": "fit", "aria-label": "See the whole map" }, icon("corners-out")));
$(".zoom").addEventListener("click", (e) => { const z = e.target.closest("[data-zoom]")?.dataset.zoom; if (z === "fit") fit(); else if (z) zoom(z === "in" ? 1.4 : 1 / 1.4, undefined, undefined, 220); });
new ResizeObserver(() => { if (plan && !touched) fit(0); }).observe(svg);
