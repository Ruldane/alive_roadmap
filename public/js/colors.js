// The colours of the lines. The page draws with them and the server checks them, so nothing here touches the page.
export const COLORS = { software: "#ffcd00", cloud: "#0064b0", data: "#837902", "llm-apps": "#c04191", agents: "#f28e42", evals: "#00814f", ml: "#62259d", models: "#cf2030", product: "#5bb9e0", field: "#8d5e2a" };
const EXTRA = ["#3b7a78", "#b0446a", "#4c5b6b"], HOME = "ai", INK = "#14203a";
/** Colours for the lines of any other map, far enough from each other side by side. */
const PALETTE = ["#0064b0", "#f28e42", "#00814f", "#c04191", "#ffcd00", "#62259d", "#cf2030", "#5bb9e0", "#8d5e2a", "#837902"];
/** The same lines on a dark page: lighter, so that they stand out as much, and written on in dark. */
const AT_NIGHT = { "#0064b0": "#4a9ee8", "#837902": "#b3a628", "#c04191": "#e07ab6", "#00814f": "#35b57c", "#62259d": "#ad84e6", "#cf2030": "#f0707c", "#8d5e2a": "#c9945a", "#3b7a78": "#5fb0ad", "#b0446a": "#e0809f", "#4c5b6b": "#93a5b8" };
/** The ground of the map in each look: --map in app.css. */
const DAY_MAP = "#f8fafc", NIGHT_MAP = "#0c121d";

const parts = (hex) => [1, 3, 5].map((n) => parseInt(hex.slice(n, n + 2), 16) / 255), linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const light = (hex) => { const [r, g, b] = parts(hex).map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const mix = (hex, to, part) => `#${parts(hex).map((v, i) => Math.round((v + (parts(to)[i] - v) * part) * 255).toString(16).padStart(2, "0")).join("")}`;
/** How far apart two colours look: 0 is the same, about 0.1 is easy to mix up on a map. */
export const distance = (a, b) => {
  const lab = (hex) => { const [r, g, bl] = parts(hex).map(linear), l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * bl), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * bl), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * bl); return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s]; };
  const [x, y] = [lab(a), lab(b)]; return Math.hypot(...x.map((v, i) => v - y[i]));
};
/** The colour a line has when nobody chose another one. */
export const firstColor = (id, i = 0, map = HOME) => (map === HOME ? COLORS[id] ?? EXTRA[i % EXTRA.length] : PALETTE[i % PALETTE.length]);
/** The same colour in the look on show. In the dark, one that would sink into the map is made lighter until it stands out. */
export function shown(color, dark) {
  if (!dark) return color;
  if (AT_NIGHT[color]) return AT_NIGHT[color];
  for (let part = 0; part < 1; part += 0.05) { const c = mix(color, "#ffffff", part); if (contrast(c, NIGHT_MAP) >= 6) return c; }
  return "#ffffff";
}
/** Dark or white, whichever reads better on this colour. */
export const inkOn = (color) => (contrast(color, INK) > contrast(color, "#ffffff") ? INK : "#fff");
/** On a light page a line must not melt into the map. The yellow of the metro is the lightest one allowed. */
export const tooPale = (color) => contrast(color, DAY_MAP) < 1.4;
