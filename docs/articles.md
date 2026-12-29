# Daily articles

Every day, up to 4 recent articles per goal, chosen by Claude Code and checked by the app. The same rounds look for fresh offers: see [openings.md](openings.md).

## Goals
`targets()` in `daily.ts`: each job and each project that somebody follows. A map nobody follows costs nothing, except AI, which always has a general list. A job somebody added by its name is a private goal, `job:<person>:<id>`, like a project. At most 6 searches a day over all maps, one after the other, those that waited longest first: with 15 jobs, each gets a turn every three days. A person whose goals have no article yet sees the general list of the map, with the same boxes to tick.

## Who starts it
- `npm run daily:on [08:00]` creates the Windows task "AI roadmap daily reading" with the user's own rights (`scripts/schedule.ts`). If the computer was off or offline, it runs when it is back. `npm run daily:off` removes it, `npm run daily:status` tells the next run.
- The open app looks every hour, and there is a "Look now" button.

`Articles.claim` makes sure that only one of them searches for a goal on a given day. A search that stopped halfway can be taken again after 20 minutes, one with a problem after an hour.

A laptop that sleeps still wakes programs for a moment, with the network off. So nothing starts without the internet, a connection cut on the way ends the round, and the open app never begins a round while the last one is open.

The task starts the database when it is not running, and Docker Desktop too.

## How Claude Code is started
`runClaude` (`claudecode.ts`) runs `claude -p` with the prompt on its input. It is restricted on purpose: web search, page reading, and four tools of this MCP server (`list_experts`, `list_articles`, `search_skills`, `suggest_article`), set by `ROADMAP_TOOLS`. For a project it gets only `list_articles` and `suggest_article`. `ROADMAP_TARGET` fixes the map and the goal, so it cannot write in another list. It works in an empty folder, keeps no session, and has no access to files or commands.

The API key is removed from its environment: it uses the subscription Claude Code is signed in with. The model is `sonnet`, or `ROADMAP_CLAUDE_MODEL`. One goal takes two to three minutes. `CLAUDE_BIN` gives the path of the program when it is not found.

## What gets in (`Articles.add`)
By a listed expert, in English, published in the last 30 days with a date on the page, not a video, not already a source of the map, not suggested before. Title, author and date come from the page. Claude writes only "about", "why" and the stations.

For a project the list of experts does not apply: any recognised author of the subject, up to 180 days old.

What happened is in `data/daily.log`, and in the `searches` table for the page.
