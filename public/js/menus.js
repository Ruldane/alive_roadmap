// The two menus of the header: which field, and whose map.
import { $, h, toast } from "./dom.js";

for (const [button, menu] of [["#field", "#fields"], ["#who", "#people"]]) $(menu).addEventListener("beforetoggle", (e) => {
  if (e.newState !== "open") return;
  const r = $(button).getBoundingClientRect();
  $(menu).style.left = `${Math.max(8, Math.min(r.left, innerWidth - 348))}px`; $(menu).style.top = `${r.bottom + 8}px`;
});
const shut = (id) => { if ($(id).matches(":popover-open")) $(id).hidePopover(); };
const row = ({ on, title, note, mark, click }) => h("button.row", { "aria-current": on ? "true" : null, onclick: click }, h("i", { class: mark ?? "", "aria-hidden": "true" }), h("strong", {}, title), note ? h("span", {}, note) : null);

let last = "";
export function drawMenus(app) {
  const { state } = app, key = JSON.stringify([state.maps, state.people, state.database, app.map, app.person]);
  if (key === last) return; // a menu that is open must not lose what is being typed in it
  last = key;
  $("#fields").replaceChildren(h("h2", {}, "Fields"), ...state.maps.map((m) => row({ on: m.id === app.map, title: m.name, note: `${m.skills} skills`, click: () => { shut("#fields"); if (m.id !== app.map) void app.go({ map: m.id }); } })),
    h("p", {}, "Each field has its own map, counted in its own job postings."));
  const name = h("input", { id: "new-name", maxlength: 40, placeholder: "New profile", "aria-label": "Name of the new profile", autocomplete: "off" });
  $("#people").replaceChildren(
    row({ on: !app.person, title: "General map", note: "The market, with nobody's marks", mark: "globe", click: () => { shut("#people"); if (app.person) void app.go({ person: "" }); } }),
    h("h2", {}, "Profiles"),
    ...state.people.map((p) => row({ on: p.id === app.person, title: p.name, note: p.maps.flatMap((m) => state.maps.find((x) => x.id === m)?.name ?? []).join(", ") || "No roadmap yet", mark: "head", click: () => { shut("#people"); if (p.id !== app.person) void app.go({ person: p.id }); } })),
    state.database ? h("p.warn", {}, state.database) : h("form", { onsubmit: async (e) => {
      e.preventDefault();
      if (!name.value.trim()) return name.focus();
      // The first roadmap opens on the map being looked at, with no job yet: the start card asks for it.
      try { const { id } = await app.post("/api/profile/new", { name: name.value.trim(), jobs: app.filter ? [app.filter] : [], hoursPerWeek: 8 }); shut("#people"); await app.go({ person: id }); app.open(app.profile()?.jobs.length ? "route" : "job"); } catch (x) { toast(x.message, true); }
    } }, name, h("button.go", { type: "submit" }, "Create")));
}
