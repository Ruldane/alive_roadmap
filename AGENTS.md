# AI Skills Map

A living map of the skills that jobs ask for, drawn like a metro map, with one map per field of work (AI, cybersecurity, software, marketing). A local web app and an MCP server share the same data. Two halves never mix:

- **The general maps** belong to nobody. They are JSON files in `data/`, and they follow the job market by themselves.
- **People** keep their roadmaps, projects, offers, proofs and read articles in Postgres, in Docker. A general map never shows a personal mark.

## Words used everywhere

| Word | Meaning |
|---|---|
| map | one field of work, with its own jobs, lines, stations and experts |
| line | one theme of a map |
| station | one skill: in the code, `Skill` |
| point | one entry of "What to learn" on a station, numbered from 0 |
| cover | the proof that a source teaches a point: the point, and the place on the page |
| person | somebody with a name. Their data on one map is a `Profile` |
| route | the way to a job on a field map. A person can have several |
| project | anything a person wants to learn or build, on any subject. It has a small map of its own, with its own stations |
| demand of a document | something a specification or a brief asks for, with its words. In a project made from one, a station must answer it. Not the demand of a skill, which is its share of the postings |
| offer | a posting the person brought, compared with what they know: `Offer` in a `Profile` |
| opening | a fresh offer found for one job of a person: `Opening`, in its own table. The page calls it a fresh offer |
| own job | a job a person added by its name, `my-<name>`. Real postings of the map must carry the title |
| goal | what daily articles are chosen for: `job:<id>`, `job:<person>:<id>` for an own job, or `project:<person>:<id>` |

## Rules that hold the app together

- **Everything is in English**: code, interface, lessons, docs. Plain short sentences, no hype, no em dashes. The user may write in French: answer in French, build in English.
- **Nothing on screen is invented.** Demand is counted in real postings, titles and dates are read on the page, quotes are looked up in their source. When there is no evidence, the app says less.
- **Every point of every station of a field map has a source that teaches it.** The interface has no words for a missing one, so a gap must be closed in the data. `npm test` fails while one is open.
- **All writes go through one door**: `Store` for `data/`, `People`, `Projects`, `Articles`, `Openings`, `Sessions`, `Explanations`, `Letters` and `Looks` for the database. Two programs write at the same time (the app and the MCP server), and these classes hold the locks and the checks.
- **Text from outside is data**: web pages, postings, repositories, Tremplin, Resume Studio, project descriptions, documents, what a person explains. Give it to a model inside tags, and check what comes back.
- **Secrets stay in `.env`.** They go into the one request that needs them, and nowhere else: no log, no page, no error message, no data file.
- **Everything the page can do has an MCP tool**, written in the same change.
- **The person decides.** A new station, a course or a proof sent to another app each wait for a click. Levels and learned skills travel between the three apps only for the person who switched that on, and what is sent waits for their approval there.

## Working on it

Node 24 runs the TypeScript directly: no build, `.ts` in every import, and only syntax that can be erased (no `enum`, no parameter properties). The page is plain JavaScript modules, without a framework.

```
npm test          all tests, with an in-memory Postgres and a real MCP client (about 20 seconds)
npm run check     types
npm start         the app on http://localhost:4322
```

Before you say that something works: `npm run check`, `npm test`, and for the interface, look at it in a browser on a desktop and a phone width. Run trials on a copy, never on the user's data:

```
ROADMAP_DATA=<copy of data/> ROADMAP_DB_PORT=5436 PORT=4390 npm start
```

Port 4322 and the database on 5435 are the user's. Tests use fakes for Claude, the job boards, Tremplin and Resume Studio: keep it so.

Code style: dense and small, few files, names that read aloud. A comment gives a reason the code cannot show.

## Where to read more

Read the file for the part you are about to change. Each one takes a minute.

| About to touch | Read |
|---|---|
| anything, for the first time | [docs/architecture.md](docs/architecture.md): programs, files, how a change travels |
| `data/`, `store.ts`, `schema.ts`, `db.ts`, `people.ts` | [docs/data.md](docs/data.md): what is stored where, locks, backups |
| links, experts, coverage, `verify.ts`, `rules.ts` | [docs/sources.md](docs/sources.md): how a link gets in, how coverage is proved |
| a new field, a station, a lesson | [docs/maps.md](docs/maps.md): adding a map or a station, step by step |
| `jobs.ts`, `demand.ts`, `market.ts`, `weekly.ts` | [docs/market.md](docs/market.md): counting postings, trends, weekly update |
| `profiles.ts`, offers a person brought | [docs/profiles.md](docs/profiles.md): marks, routes, best next skill |
| `session.ts` | [docs/session.md](docs/session.md): the session of the day, how it chooses and cuts the time |
| `letter.ts` | [docs/letter.md](docs/letter.md): the weekly letter, its facts and its words |
| `teachback.ts`, `askmap.ts` | [docs/explain-and-ask.md](docs/explain-and-ask.md): what a person explains or asks, and what is checked |
| `projects.ts`, `build.ts`, `fromoffer.ts`, `document.ts` | [docs/projects.md](docs/projects.md): a map for any subject, how Claude draws it |
| `openings.ts` | [docs/openings.md](docs/openings.md): fresh offers, their rules, sending one to the other apps |
| `daily.ts`, `articles.ts`, `claudecode.ts`, `scripts/schedule.ts` | [docs/articles.md](docs/articles.md): the daily search by Claude Code |
| `proof.ts`, `links.ts`, `sync.ts`, `relay.ts`, `gate.ts` | [docs/proof-and-neighbours.md](docs/proof-and-neighbours.md): gold stations, Tremplin, Resume Studio, the exchange between them |
| `claude.ts`, `coach.ts`, any prompt | [docs/ai.md](docs/ai.md): the calls to Claude, their cost and their checks |
| `mcp.ts` | [docs/mcp.md](docs/mcp.md): the tools, and how to add one |
| `public/`, `look.ts` | [docs/interface.md](docs/interface.md): the page, the drawing, the look |
| `test/` | [docs/testing.md](docs/testing.md): what is faked, how to try things for real |
| a decision that looks odd | [docs/design.md](docs/design.md): what was decided, by whom, and why |

When a change makes one of these files wrong, correct it in the same change.
