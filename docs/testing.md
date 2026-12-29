# Testing

`npm test` runs everything with Node's own test runner. Each test makes a small roadmap in a temporary folder (`helpers.ts`).

| Real | Fake |
|---|---|
| files, locks, two programs at once | Anthropic (`fakeModel`: prepared answers) |
| SQL, on PGlite: Postgres inside Node | web pages, job boards (prepared). A test of the server also gives `withoutKey`, so that no route starts the real Claude Code |
| the MCP server, over stdio with a real client | Tremplin, Resume Studio, GitHub, Claude Code |
| the HTTP server | |

"the real data follows every rule" checks what is in `data/`: valid files, prerequisites, experts, dates, and no point without a source on any map.

## Trying things for real
Use a copy of the data, a second database and another port:

```
cp -r data /tmp/trial
ROADMAP_DB_PORT=5436 docker compose -p roadmap-trial up -d --wait
ROADMAP_DATA=/tmp/trial ROADMAP_DB_PORT=5436 PORT=4390 npm start
ROADMAP_DATA=/tmp/trial ROADMAP_DB_PORT=5436 npm run daily        (uses the Claude subscription)
ROADMAP_DB_PORT=5436 docker compose -p roadmap-trial down -v      (deletes the trial database)
```

Opening the page or drawing a project on the copy is safe. The button that sends an offer is not: without `CLAUDE_BIN=none` it reaches the user's real Tremplin and Resume Studio.

Check a link by hand with `node scripts/check-link.ts <address>`.

Tests must not reach the network, the user's database or the user's other apps. Nothing is written to Tremplin or Resume Studio while trying things out. A trial app on this computer would reach the real ones through Claude Code: start it with `CLAUDE_BIN=none`, or with tokens and addresses of pretend servers.
