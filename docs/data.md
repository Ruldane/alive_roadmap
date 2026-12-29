# Data

## Files: the general maps
`data/` is the AI map. Every other field is in `data/maps/<id>/`, with the same files and a `map.json`.

| File | Holds | Written by |
|---|---|---|
| `map.json` | name, jobs, words found in the titles of their postings (AI has its own rules in `jobs.ts`) | `Atlas.create` |
| `roadmap.json` | lines, stations, lessons, sources with their coverage | `Store.edit` |
| `experts.json` | recognised people and organisations, why, where they publish | `addExpert` |
| `postings.json` | which postings were counted, with their link. Never their text | `savePostings` |
| `market/<date>.json` | one count, for the trends. Never rewritten: a lost week cannot be counted again | `savePostings` |
| `cache-postings.json` | the text of the postings, for new search words. Not in git | `savePostings` |
| `proposals.json`, `settings.json` | suggested stations, switches | the store. Not in git |
| `history/` | the last 30 versions of `roadmap.json` and `experts.json` | before each change |

The store writes a temporary file and renames it, under `write.lock`. A lock older than 10 seconds is considered abandoned. Every read checks the time and size of the file, so two programs always see each other's changes. The whole roadmap is validated before each write: a bad change leaves the file as it was.

To repair: copy a file from `history/` over `roadmap.json`.

## Postgres: people
`compose.yaml` runs `postgres:17-alpine` on 127.0.0.1:5435, with the volume `ai-roadmap_people`. The tables are made on first use (`SCHEMA` in `db.ts`).

| Table | Holds |
|---|---|
| `people` | name. A deleted person is only marked, with `deleted` |
| `roadmaps` | one row per person and map: a whole `Profile` as JSON |
| `roadmap_history` | the state of that row at the first change of each day |
| `projects` | one row per project: its text, map, lessons, links and marks as JSON. A deleted one is only marked |
| `openings` | fresh offers with their text, and what was hidden or sent. They stay, so that none is shown twice |
| `sessions` | the sessions of each person, with what is ticked |
| `explanations` | what a person explained, by station, with what was found clear or missing |
| `looks` | the look of the page for each person: light, dark or system, and the colours they chose for lines |
| `letters` | the letters from the market, one a day at most for each person |
| `articles`, `reads`, `searches` | the daily reading, who read what, one line per search, for offers too |
| `linked` | the one person whose Tremplin and Resume Studio these are |
| `imported` | old files taken over once, such as `progress.json` |

`People.change` locks the row, so two programs cannot lose each other's change. A change that changes nothing is not written, and wakes up no page. Add a field to `Profile` with a default in `blank()`: older rows do not have it.

Saving by hand: `docker compose exec db pg_dump -U roadmap roadmap > people.sql`. `docker compose down` keeps the data. Adding `-v` deletes every profile.
