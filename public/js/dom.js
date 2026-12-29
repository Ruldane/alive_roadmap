// Small helpers. Text always goes in as text, never as HTML: lessons and answers can come from outside.
export const $ = (q, el = document) => el.querySelector(q);
export const $$ = (q, el = document) => [...el.querySelectorAll(q)];
export function h(tag, props = {}, ...kids) {
  const [name, ...classes] = tag.split("."), el = document.createElement(name || "div");
  if (classes.length) el.className = classes.join(" ");
  fill(el, props, kids);
  return el;
}
export function s(tag, props = {}, ...kids) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  fill(el, props, kids);
  return el;
}
/** One of the icons of icons.svg. The text beside it gives the name, so it is hidden from screen readers. */
export const icon = (name) => s("svg", { class: "icon", viewBox: "0 0 256 256", "aria-hidden": "true" }, s("use", { href: `/icons.svg#${name}` }));
function fill(el, props, kids) {
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(3).filter((x) => x !== undefined && x !== null && x !== false));
}
export const link = (url, props, ...kids) => h("a", { ...props, href: /^https:\/\//.test(url) ? url : "#", target: "_blank", rel: "noopener noreferrer" }, ...kids);
export const pct = (n) => (n === null || n === undefined ? "?" : `${Math.round(n * 100)}%`);
/** 14:05 today, the date before that. */
export const time = (iso) => { const d = new Date(iso); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false }) : day(iso.slice(0, 10)); };
export const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
/** "3 hours ago", for what was published a moment ago. */
export const ago = (iso) => { const n = Math.max(0, (Date.now() - Date.parse(iso)) / 3_600_000); return n < 1 ? "less than an hour ago" : n < 36 ? `${Math.round(n)} ${Math.round(n) === 1 ? "hour" : "hours"} ago` : day(iso.slice(0, 10)); };
export const month = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" });
export const count = (n) => new Intl.NumberFormat("en-US", { notation: n >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n);

/** A share over the weeks, once there are two counts to join. */
export function spark(history, color = "currentColor") {
  if (!history || history.length < 2) return null;
  const w = 132, top = 5, high = 30, max = Math.max(...history.map(([, v]) => v), 0.01), min = Math.min(...history.map(([, v]) => v)), span = Math.max(max - min, 0.04), low = Math.max(0, (max + min) / 2 - span / 2);
  const at = history.map(([, v], i) => [4 + (i * (w - 8)) / (history.length - 1), top + high - ((v - low) / span) * high]), end = at.at(-1);
  return s("svg", { class: "spark", viewBox: `0 0 ${w} 40`, width: w, height: 40, role: "img", "aria-label": `From ${pct(history[0][1])} on ${day(history[0][0])} to ${pct(history.at(-1)[1])} on ${day(history.at(-1)[0])}` },
    s("polyline", { points: at.map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" "), fill: "none", stroke: color, "stroke-width": 3, "stroke-linejoin": "round", "stroke-linecap": "round" }), s("circle", { cx: end[0], cy: end[1], r: 4.5, fill: color }));
}
export async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done); } catch { toast("The browser did not allow copying. Select the text and copy it.", true); }
}

let timer;
export function toast(text, bad = false) {
  const el = $("#toast");
  el.textContent = text; el.className = bad ? "show bad" : "show";
  clearTimeout(timer); timer = setTimeout(() => (el.className = ""), bad ? 9000 : 4500);
}

async function failure(res) { try { return (await res.json()).message; } catch { return "Something went wrong."; } }
export async function api(path, body, signal) {
  let res;
  try { res = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal } : { signal }); }
  catch (e) { throw e.name === "AbortError" ? e : new Error("The app is not answering. Is it still running?"); }
  if (!res.ok) throw new Error(await failure(res));
  return res.json();
}
/** Reads an answer while it is being written. */
export async function streamText(path, body, onText, signal) {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  if (!res.ok) throw new Error(await failure(res));
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let all = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    all += value;
    const cut = all.indexOf("\u0000");
    if (cut >= 0) { onText(all.slice(0, cut)); throw new Error(all.slice(cut + 1) || "The answer was cut."); }
    onText(all);
  }
  return all;
}

function inline(text) {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((p) => p.startsWith("`") && p.length > 2 ? h("code", {}, p.slice(1, -1)) : p.startsWith("**") && p.length > 4 ? h("strong", {}, p.slice(2, -2)) : p);
}
/** The little Markdown the teacher writes: paragraphs, lists, bold, code. */
export function prose(text) {
  const out = [], lines = text.replace(/\r/g, "").split("\n");
  let para = [], list = null;
  const flush = () => { if (para.length) out.push(h("p", {}, inline(para.join(" ")))); para = []; list = null; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], item = l.match(/^\s*(?:[-*]|(\d+)[.)])\s+(.*)/);
    if (/^\s*```/.test(l)) {
      flush();
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push(h("pre", { tabindex: 0 }, h("code", {}, code.join("\n"))));
    } else if (item) {
      if (para.length) flush();
      if (!list) out.push((list = h(item[1] ? "ol" : "ul")));
      list.append(h("li", {}, inline(item[2])));
    } else if (!l.trim()) flush();
    else para.push(l.replace(/^#+\s*/, "").trim());
  }
  flush();
  return out;
}
