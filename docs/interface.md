# The page

`public/`, plain modules, no build. `index.html` has the frame, `app.css` all the styles, `icons.svg` the icons (Phosphor, MIT license).

| File | Holds |
|---|---|
| `main.js` | the `app` object: where the person is, the state from the server, the address. Loads, draws, listens to `/api/events` |
| `side.js` | the six menus, the list of the open one, the menu of people |
| `net.js`, `map.js` | geometry of the lines and names, then the drawing in SVG, zoom and pan |
| `lines.js` | the same map as vertical strips, in the List tab |
| `today.js` | the time there is, the session and its steps |
| `projects.js` | a new project, one made from an offer, its stations, one station, its settings |
| `mine.js` | jobs, routes, the offers a person keeps, the profile |
| `offers.js`, `articles.js` | fresh offers and articles: the same lists serve a menu and the tab of a job or project |
| `skill.js`, `week.js` | the panel of a station, the panels of the market |
| `kit.js`, `dom.js` | shared pieces, `h()` to build elements, `icon()` |

## Six menus, never one list for everything
Today, Maps, Jobs, Projects, Offers, Articles. Each has its own list on the left and, where something can be added, its own button. Above the content: the title of the place, its actions, its tabs. A thing has one home: do not add a project to the list of jobs, or a field to the list of projects.

The address says where the person is: `#/jobs/ai/ai-engineer/offers?open=<station>`. `app.go({ menu, map, id, tab, open })` changes it, and everything is drawn from it. The person stays in `sessionStorage`; a new visit opens the general map.

## How it draws
`app.render()` redraws the page. A page or a panel is a function that returns elements. Text the person is typing lives in `draft(app, name, start)`, so a redraw keeps it. `h()` sets text, never HTML: nothing from outside can become markup.

A field map runs along fixed paths. A project map is computed (`project()` in `net.js`): it reads from left to right in the order to learn, one height for each line.

## The look
A calm work tool around a transport map. White and cool grey, one blue for what can be clicked, line colours for the map only. Known is a filled ring with a tick, learning has a dot, proven is gold. Yellow is for what comes next. The typeface is Sofia Sans, served from here. Two radii: 8 pixels for controls, 12 for what holds them. Shadows only on what floats.

- A line's colour comes from its place, and `inkOn` chooses black or white on top. Keep text at a contrast of 4.5 or more.
- On a field map, the size of a station is its demand and arrows show movement.
- Every state has its words: loading, empty, working, failed. Never an empty space without a next step.
- Every control works with the keyboard and has a name for screen readers. `prefers-reduced-motion` is respected.
- On a phone the menus go to the bottom, and the list opens from the button next to the title.
- Check at 1440, 1240 and 390 pixels wide.

There is no wording for a point of a field map without a source: see [sources.md](sources.md).
