# Architecture

Four programs share one set of modules in `src/`.

| Program | Started by | Does |
|---|---|---|
| `server.ts` | `npm start` | the page and its API on 127.0.0.1, weekly count, letters, daily articles and offers, and the exchange with the other apps while it is open |
| `mcp.ts` | Claude Code, Codex, any MCP client | the tools of docs/mcp.md over stdio, on the same data |
| `daily.ts` | the Windows scheduled task, `npm run daily` | weekly count when due, then articles with Claude Code, then fresh offers from the job boards and Claude Code |
| `weekly.ts` | `npm run update` | the count alone, for all maps |

## Layers
```
server.ts  mcp.ts  daily.ts  weekly.ts            programs
coach.ts  build.ts  document.ts  askmap.ts  proof.ts  links.ts  sync.ts  what can be done: teach, plan, review, talk to other apps, keep them in step
relay.ts  gate.ts  claudecode.ts                  Claude Code and Codex: one guarded call to another app, or a restricted search
store.ts (data/)                                  the only code that writes files
people.ts projects.ts articles.ts openings.ts session.ts teachback.ts letter.ts look.ts  the only code that writes SQL
schema.ts  profiles.ts  maps.ts  rules.ts         shapes and rules, no input or output
jobs.ts  demand.ts  market.ts  match.ts           reading postings and counting
verify.ts  claude.ts  db.ts                       the outside: web pages, Anthropic, Postgres
```
`Atlas` (in `store.ts`) opens one `Store` per map: `atlas.get("ai")`, `atlas.all()`, and `atlas.people` for the database.

## How a change travels
1. A click sends `POST /api/...` to `server.ts`, or an assistant calls an MCP tool.
2. The store or the database class takes its lock, reads the latest data, checks the change, writes.
3. The server watches the files of every map (`fs.watch`) and listens to Postgres (`listen roadmap`), whoever wrote.
4. It tells open pages through `/api/events`. The page asks for `/api/state` again and draws the difference.

So the page needs no answer from the MCP server, and the MCP server knows nothing about the page.

## Errors
`RoadmapError` is a sentence for the person: the page and the tools show it as it is. `ModelError` is the same for Claude. Anything else is logged on the server, and the page says "Something went wrong."

## Without the extras
- No API key: maps, lessons, sources, marks, offers and routes work. The route to a job follows demand, and Claude Code does the rest with the subscription: it draws the projects, reads documents and explanations, writes the letter and answers questions.
- No Docker: the general maps work. The page says what to do to get the profiles back.
- No tokens for the neighbours: Claude Code carries the messages, or Codex when Claude Code cannot. Without either, the panels give a request to copy.
