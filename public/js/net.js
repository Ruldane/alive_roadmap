// Works out where everything goes. The line paths are drawn by hand; stations and labels are placed by the code,
// so a skill added tomorrow finds its own spot.
import { s } from "./dom.js";

export const COLORS = { software: "#ffcd00", cloud: "#0064b0", data: "#837902", "llm-apps": "#c04191", agents: "#f28e42", evals: "#00814f", ml: "#62259d", models: "#cf2030", product: "#5bb9e0", field: "#8d5e2a" };
const EXTRA = ["#3b7a78", "#b0446a", "#4c5b6b"], DARK_TEXT = new Set(["#ffcd00", "#f28e42", "#5bb9e0"]);
/** Colours for the lines of any other map, far enough from each other side by side. */
const PALETTE = ["#0064b0", "#f28e42", "#00814f", "#c04191", "#ffcd00", "#62259d", "#cf2030", "#5bb9e0", "#8d5e2a", "#837902"];
const HOME = "ai";
/** The same lines on a dark page: lighter, so that they stand out as much, and written on in dark. */
const AT_NIGHT = { "#0064b0": "#4a9ee8", "#837902": "#b3a628", "#c04191": "#e07ab6", "#00814f": "#35b57c", "#62259d": "#ad84e6", "#cf2030": "#f0707c", "#8d5e2a": "#c9945a", "#3b7a78": "#5fb0ad", "#b0446a": "#e0809f", "#4c5b6b": "#93a5b8" }, LIFTED = new Set(Object.values(AT_NIGHT));
export const colorOf = (id, i = 0, map = HOME) => { const c = map === HOME ? COLORS[id] ?? EXTRA[i % EXTRA.length] : PALETTE[i % PALETTE.length]; return document.documentElement.dataset.look === "dark" ? AT_NIGHT[c] ?? c : c; };
export const inkOn = (color) => (DARK_TEXT.has(color) || LIFTED.has(color) ? "#14203a" : "#fff");

const PATHS = {
  field: [[640, 150], [1150, 150], [1315, 315], [2960, 315]],
  product: [[760, 315], [1150, 315], [1315, 150], [2300, 150]],
  agents: [[760, 480], [1640, 480], [1805, 645], [2960, 645]],
  "llm-apps": [[110, 645], [1640, 645], [1805, 480], [2960, 480]],
  cloud: [[640, 945], [1330, 945], [1495, 1110], [2960, 1110]],
  data: [[110, 1110], [1330, 1110], [1495, 945], [2960, 945]],
  ml: [[640, 1275], [1840, 1275], [2005, 1440], [2960, 1440]],
  models: [[860, 1440], [1840, 1440], [2005, 1275], [2960, 1275]],
  software: [[330, 1470], [330, 990], [500, 820], [500, 90]],
  evals: [[2420, 60], [2420, 700], [2620, 900], [2620, 1530]],
};
const RIVER = [[-400, 850], [200, 700], [560, 860], [980, 806], [1400, 752], [1700, 720], [2080, 800], [2460, 880], [2780, 830], [3500, 735]];
const RADIUS = 46, BOX = { x: 40, y: 20, w: 3110, h: 1560 };

/** Every other map borrows the same drawn paths, turned over, so that each one has its own shape. */
const TURNS = [[-1, 1], [1, -1], [-1, -1]], ORDER = ["llm-apps", "agents", "software", "evals", "cloud", "data", "ml", "models", "product", "field"];
const turned = ([x, y], [a, b]) => [a < 0 ? 2 * BOX.x + BOX.w - x : x, b < 0 ? 2 * BOX.y + BOX.h - y : y];
const span = (points) => points.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
const turnOf = (map) => TURNS[[...map].reduce((n, c) => n + c.charCodeAt(0), 0) % TURNS.length];
function pathsFor(map, lines, skills) {
  if (map === HOME) return PATHS;
  // The line with the most stations takes the longest path.
  const size = (l) => skills.filter((x) => x.line === l.id).length, slots = ORDER.slice(0, lines.length).map((k) => PATHS[k]).sort((a, b) => span(b) - span(a)), turn = turnOf(map);
  return Object.fromEntries([...lines].sort((a, b) => size(b) - size(a)).slice(0, slots.length).map((l, i) => {
    const p = slots[i].map((q) => turned(q, turn)), across = p[0][0] !== p.at(-1)[0] && p[0][0] > p.at(-1)[0] + 500;
    return [l.id, across ? p.reverse() : p];
  }));
}
export function river(map, shift = 0) {
  const p = RIVER.map((q) => (map === HOME ? q : turned(q, turnOf(map)))), at = ([x, y]) => `${x} ${y + shift}`;
  if (p[0][0] > p.at(-1)[0]) p.reverse();
  return `M${at(p[0])} C${at(p[1])} ${at(p[2])} ${at(p[3])} C${at(p[4])} ${at(p[5])} ${at(p[6])} C${at(p[7])} ${at(p[8])} ${at(p[9])}`;
}

/** The map of a project reads from left to right, in the order to learn. Each line has its own height. It leaves from a station it needs on another line when the way down there is free, one line for each such station. */
const GAP = 185;
function project(lines, skills) {
  // Names need room on their own line only: a station on another line can come sooner.
  const used = new Set(), at = new Map(), last = new Map();
  let x = 40;
  for (const s of skills) { x = Math.max(x + 90, (last.get(s.line) ?? -100) + 175); last.set(s.line, x); at.set(s.id, { x, y: 150 + GAP * lines.findIndex((l) => l.id === s.line) }); }
  const paths = Object.fromEntries(lines.map((l) => {
    const mine = skills.filter((s) => s.line === l.id), a = at.get(mine[0].id), end = [Math.max(at.get(mine.at(-1).id).x, a.x + 1), a.y];
    const free = (p) => { if (used.has(p)) return false; const down = Math.abs(a.y - p.y); return p.x + down + 20 <= a.x && ![...at.values()].some((q) => (q.y - p.y) * (q.y - a.y) < 0 && Math.abs(p.x + Math.abs(q.y - p.y) - q.x) < 95); };
    const from = mine[0].prereqs.map((id) => skills.find((s) => s.id === id)).filter((s) => s && s.line !== l.id).map((s) => at.get(s.id)).filter(free).sort((p, q) => q.x - p.x)[0];
    if (!from) return [l.id, [[a.x, a.y], end]];
    used.add(from);
    return [l.id, [[from.x, from.y], [from.x + Math.abs(a.y - from.y), a.y], end]];
  }));
  return { box: { x: 0, y: 0, w: x + 230, h: 150 + GAP * (lines.length - 1) + 110 }, paths, at };
}

function rounded(points) {
  let d = `M${points[0].join(" ")}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const toward = (p) => { const dx = p[0] - b[0], dy = p[1] - b[1], len = Math.hypot(dx, dy), k = Math.min(RADIUS, len / 2) / len; return `${b[0] + dx * k} ${b[1] + dy * k}`; };
    d += ` L${toward(a)} Q${b.join(" ")} ${toward(c)}`;
  }
  return `${d} L${points.at(-1).join(" ")}`;
}

const pen = document.createElement("canvas").getContext("2d");
export const FONT = 28, LEADING = 29;
const width = (t) => { pen.font = `620 ${FONT}px "Sofia Sans Semi Condensed Variable"`; return pen.measureText(t).width; };
function wrap(text, max) {
  const out = [];
  for (const word of text.split(" ")) { const last = out.at(-1); if (last !== undefined && width(`${last} ${word}`) <= max) out[out.length - 1] = `${last} ${word}`; else out.push(word); }
  return out;
}
const hit = (a, b) => Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) * Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));

export function layout(lines, skills, map = HOME) {
  let extra = 0;
  const { box, paths, at: fixed } = map === "project" ? project(lines, skills) : { box: { ...BOX }, paths: pathsFor(map, lines, skills) };
  const tracks = lines.map((l, i) => {
    let points = paths[l.id];
    if (!points) { const y = 1620 + 165 * extra++; points = [[640, y], [2960, y]]; box.h = y + 120; }
    const d = rounded(points), path = s("path", { d }), length = path.getTotalLength(), dots = [];
    for (let t = 0; t <= length; t += 14) { const p = path.getPointAtLength(t); dots.push([p.x, p.y]); }
    return { ...l, number: i + 1, color: colorOf(l.id, map === HOME ? extra : i, map), ink: inkOn(colorOf(l.id, map === HOME ? extra : i, map)), d, path, length, dots, start: points[0], up: points[1][0] === points[0][0] ? Math.sign(points[1][1] - points[0][1]) : 0, stations: [] };
  });

  const points = (t) => paths[t.id];
  // Stations: evenly spread along the line, then moved off the crossings.
  for (const t of tracks) {
    const mine = skills.filter((x) => x.line === t.id), others = tracks.filter((o) => o !== t).flatMap((o) => o.dots), gap = t.length / Math.max(1, mine.length - 1);
    const clear = (at) => { const p = t.path.getPointAtLength(at); let m = 1e9; for (const [x, y] of others) { const d = Math.hypot(p.x - x, p.y - y); if (d < m) m = d; } return m; };
    mine.forEach((skill, i) => {
      const want = mine.length === 1 ? t.length / 2 : i * gap;
      let best = fixed ? Math.max(0, t.length - (points(t).at(-1)[0] - fixed.get(skill.id).x)) : want, room = fixed ? 99 : -1;
      for (let step = 0; step <= gap * 0.42 && room < 62; step += 6) for (const at of step ? [want + step, want - step] : [want]) {
        if (at < 0 || at > t.length) continue;
        const c = clear(at);
        if (c > room + 0.5) { room = c; best = at; }
        if (room >= 62) break;
      }
      const p = t.path.getPointAtLength(best), a = t.path.getPointAtLength(Math.max(0, best - 4)), b = t.path.getPointAtLength(Math.min(t.length, best + 4));
      t.stations.push({ id: skill.id, name: skill.name, at: best, x: p.x, y: p.y, dx: fixed ? 1 : Math.abs(b.x - a.x) / Math.hypot(b.x - a.x, b.y - a.y), dy: fixed ? 0 : Math.abs(b.y - a.y) / Math.hypot(b.x - a.x, b.y - a.y), i });
    });
  }

  // Signs at the start of each line.
  const taken = [];
  for (const t of tracks) {
    const w = width(t.name) * 1.0 + 78, [x, y] = fixed ? [t.stations[0].x, t.stations[0].y] : t.start;
    t.sign = t.up === -1 ? { x: x - 26, y: y + 34, w } : t.up === 1 ? { x: x - 26 - (x + w > 3080 ? w - 52 : 0), y: y - 76, w } : { x: x - 26, y: y - 81, w };
    if (!fixed && (t.up === 1 || y + 90 > box.y + box.h)) t.sign = { x: x + 34 + w > box.x + box.w ? x - 34 - w : x + 34, y: y - 22, w };
    taken.push({ x1: t.sign.x - 6, y1: t.sign.y, x2: t.sign.x + w + 6, y2: t.sign.y + 48 });
    // A long sign can touch the next label: draw it a little further back. The labels keep their places.
    if (w > 330 && x > 400) t.sign.x -= 44;
  }

  // When another sign stands under the first station, its name goes above it, and its own sign moves up.
  for (const [n, t] of tracks.entries()) {
    const [x, y] = fixed ? [t.stations[0].x, t.stations[0].y] : t.start, under = { x1: x - 100, y1: y + 26, x2: x + 100, y2: y + 26 + 2 * LEADING };
    if (!t.up && taken.some((r, m) => m !== n && hit(under, r))) { t.sign.y -= 58; taken[n].y1 -= 58; taken[n].y2 -= 58; }
  }

  // Labels: try each side, keep the one that covers the least.
  const stations = tracks.flatMap((t) => t.stations.map((x) => ({ ...x, line: t.id }))), rings = stations.map((p) => ({ x1: p.x - 20, y1: p.y - 20, x2: p.x + 20, y2: p.y + 20 })), dots = tracks.flatMap((t) => t.dots);
  // Several rounds: a label placed early moves again once its neighbours are known.
  const free = taken.length;
  for (let round = 0; round < 3; round++) for (const [n, p] of stations.entries()) {
    const flat = p.dx > 0.85, steep = p.dy > 0.85, shapes = [];
    const add = (side, max, bias) => {
      const rows = wrap(p.name, max), w = Math.max(...rows.map(width)), hgt = rows.length * LEADING;
      const x1 = side.includes("r") ? p.x + 30 : side.includes("l") ? p.x - 30 - w : p.x - w / 2;
      const y1 = side.includes("a") ? p.y - 26 - hgt : side.includes("b") ? p.y + 26 : p.y - hgt / 2;
      shapes.push({ side, rows, w, bias, x1, y1, x2: x1 + w, y2: y1 + hgt });
    };
    const odd = p.i % 2;
    if (steep) { add("r", 210, 0); add("r", 330, 60); add("l", 210, 130); add("rb", 210, 300); add("ra", 210, 300); add("lb", 210, 420); add("la", 210, 420); }
    else if (flat) for (const max of [215, 280, 160]) { add("a", max, (odd ? 0 : 60) + (max !== 215 ? 50 : 0)); add("b", max, (odd ? 60 : 0) + (max !== 215 ? 50 : 0)); }
    else { add("ra", 210, 40); add("lb", 210, 40); add("rb", 210, 60); add("la", 210, 60); add("r", 210, 30); add("l", 210, 60); }
    if (flat) for (const side of ["ra", "la", "rb", "lb"]) add(side, 215, 260);
    let best;
    for (const c of shapes) {
      let cost = c.bias;
      for (const [m, r] of taken.entries()) if (m !== free + n) cost += hit({ x1: c.x1 - 8, y1: c.y1 - 2, x2: c.x2 + 8, y2: c.y2 + 2 }, r) * 3;
      for (const r of rings) cost += hit(c, r) * 4;
      for (const [x, y] of dots) if (x > c.x1 - 6 && x < c.x2 + 6 && y > c.y1 - 3 && y < c.y2 + 3) cost += 260;
      if (c.x1 < box.x || c.x2 > box.x + box.w) cost += 4000;
      if (c.y1 < box.y || c.y2 > box.y + box.h) cost += 40_000;
      if (!best || cost < best.cost) best = { ...c, cost };
    }
    p.label = best;
    taken[free + n] = best;
  }
  // The stop number goes to the corner where it covers no name.
  for (const p of stations) {
    const cost = ([x, y]) => taken.reduce((n, r) => n + hit({ x1: p.x + x - 13, y1: p.y + y - 13, x2: p.x + x + 13, y2: p.y + y + 13 }, r), 0);
    p.flag = [[21, -21], [21, 21], [-21, -21], [-21, 21]].reduce((a, b) => (cost(b) < cost(a) ? b : a));
  }
  return { box, tracks, stations };
}
