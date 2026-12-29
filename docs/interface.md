# The page

`public/`, plain modules, no build. `index.html` has the frame, `app.css` all the styles.

| File | Holds |
|---|---|
| `main.js` | the `app` object: state from the server, current map, person, roadmap, panel. Loads, draws, listens to `/api/events` |
| `net.js` | geometry: the paths of the lines, where stations and names go, colours |
| `map.js` | draws the metro map in SVG, zoom and pan |
| `lines.js` | the same map as vertical strips, the default on a phone |
| `articles.js` | the reading list, as tickets |
| `skill.js`, `week.js`, `mine.js` | the panels on the right |
| `menus.js`, `kit.js`, `dom.js` | menus, shared pieces, `h()` to build elements |

## How it draws
`app.render()` redraws the panel, `app.redraw()` everything. A panel is a function that returns elements. Text the person is typing lives in `draft(app, name, start)`, so a redraw keeps it. `h()` sets text, never HTML: nothing from outside can become markup.

`app.road` is the roadmap on show: `"job:<id>"`, `"offers"`, `"project:<id>"` or `"all"`. When it no longer exists, `firstRoad` chooses the first job, then the first project. The map, person and road stay in `sessionStorage`; a new visit opens the general map.

## The look: a transport map
Paper-grey ground, one blue plate, line colours, ink-black rings. Known is a filled ring with a tick, learning has a dot, proven is gold. Yellow is for what matters now. The typeface is Sofia Sans, served from here. Corners are small, shadows only on what floats.

- A line's colour comes from its place, and `inkOn` chooses black or white on top. Keep text at a contrast of 4.5 or more.
- Size of a station is its demand. Arrows show movement on the general map.
- Every control works with the keyboard and has a name for screen readers. `prefers-reduced-motion` is respected.
- Check at 1440, 1240 and 390 pixels wide.

There is no wording for a point without a source: see [sources.md](sources.md).
