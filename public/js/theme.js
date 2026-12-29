// Light, dark, or the look of the computer. It runs before the page is drawn, so that a dark page never opens in white.
(() => {
  const root = document.documentElement, night = matchMedia("(prefers-color-scheme: dark)"), CHOICES = ["light", "dark", "system"];
  let choice = "light";
  try { const kept = localStorage.getItem("roadmap.look"); if (CHOICES.includes(kept)) choice = kept; } catch { /* private window */ }
  const show = () => {
    const look = choice === "system" ? (night.matches ? "dark" : "light") : choice, was = root.dataset.look;
    root.dataset.look = look;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", look === "dark" ? "#182031" : "#ffffff");
    if (was && was !== look) dispatchEvent(new Event("look"));
  };
  night.addEventListener("change", show);
  window.look = { get choice() { return choice; }, set choice(v) { if (!CHOICES.includes(v)) return; choice = v; try { localStorage.setItem("roadmap.look", v); } catch { /* private window */ } show(); } };
  show();
})();
