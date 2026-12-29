# Proof, Tremplin and Resume Studio

## Proof: a gold station (`proof.ts`)
1. **Brief**: a mini-project with 3 to 6 criteria that code can show. Claude writes it, or it is built from "You know it when you can".
2. **Review** of a public GitHub repository, read through its API at one commit: at most 40 files and 160 KB. Forks are refused.
3. For each criterion the reviewer gives a file and an exact quote. `verify()` looks the quote up in the file. Not found means not met, whatever the reviewer says. The same function checks a review made by Claude Code (`record_proof`).
4. All criteria met: the station is `proven`, with links to the exact lines.

The app judges the code, not who wrote it, and says so.

## The two other apps (`links.ts`)
Both are the user's own local apps, reached through their MCP servers. `relay.ts` picks the way, for each app:

- **A token in `.env`**: the app calls the server itself (`McpNeighbour`).
- **No token**: Claude Code, already connected to both, makes the call (`ClaudeNeighbour`). When it is missing, signed out or out of its limit, Codex does it. The app never sees its credentials.

The rest of the code sees one `Neighbour` and does not care which.

| App | Address | Read | Write |
|---|---|---|---|
| Tremplin | `TREMPLIN_MCP_URL`, `TREMPLIN_TOKEN` | `skills_get_graph`, `memory_list_items` | `memory_create_item`: a skill learned here, which waits under "To confirm". `learning_write_goal` and `program_write_program`: a course as a draft, after a click |
| Resume Studio | `RESUME_STUDIO_MCP_URL`, `RESUME_STUDIO_TOKEN` | `list_candidates`, `list_applications`, `get_application`, `get_job` | `import_text_evidence`, `import_github_evidence`: facts that stay proposed until they are approved there. `sync_tremplin_learning`: makes it read Tremplin |

Use only their MCP tools: Tremplin forbids direct calls to its API. Approvals inside those apps belong to the user.

**Matching a level to a station** (`stationFor`): only the same name is sure. A search word, alone or inside a longer name, must be checked, and what stands in brackets counts last. A match waits for one confirmation the first time (`waiting`), and the answer is remembered in `matches`, so later readings only apply levels that rose.

**Requirements of an offer**: skills, responsibilities and experience. Diplomas, logistics and "what you won't do" are left out, and so is the example application that says it is fictional.

## In step (`sync.ts`)
A person switches on "Keep the three apps in step" on their profile. The two apps belong to one human, so one person at most is linked (`linked` table), on all their maps. `server.ts` then runs a round every five minutes (three hours through Claude Code), and a minute after a mark:

1. Tremplin's levels come in, with the skills approved there since the last round. The same name fills the station at once. Another name still waits for one confirmation.
2. What was learned here goes to Tremplin as `declared`, twenty at a time.
3. The same goes to Resume Studio as one note that says where it comes from. A reviewed project goes as its repository.
4. When Tremplin had news, Resume Studio is asked to read it (`synced.relay`).
5. Every half hour (twelve hours through Claude Code), applications that are new or changed stage are read, on the maps where offers were imported once. A removed one stays away (`dropped`).

`unsent()` decides what to send, and holds the rules against echoes: nothing that came from Tremplin, nothing Tremplin already has, nothing already in `sent`. Each skill is noted as sent right after the other app accepted it, so a failure loses nothing and repeats nothing.

Tremplin answers `pending_confirmation` and drops the request after 24 hours, without a trace. An approved skill goes to its memory, and not to its skill graph. So while something sent has not come back, a round also reads the memory, by the tag `skills-map` (`approvedFrom()`).

From there, `unanswered()` lists what was sent two days ago and never came back, and the page asks: send again, or leave it. It is never sent again by itself, because the person may have refused it.

## Through Claude Code (`relay.ts`, `gate.ts`)
One run makes one call, and takes about ten seconds. The model is only a messenger:

- `gate.ts` is a hook that stands before every tool call. It lets one tool through, replaces the input with the one the app prepared, and refuses a second write.
- After the call the same hook keeps the tool's own answer in a file for the app, and shows the model the word "Received.". So nothing the model says is believed, and text from a posting cannot steer it.
- The user's settings are loaded, because their connections are not without them. That is why the gate is needed: `--restricted` would drop the connections too.
- Rounds are rarer than with tokens: at the start, every three hours, and a minute after a mark. Applications are read twice a day.

The names of the servers in Claude Code must be `tremplin` and `resume-studio`.

**By hand**, an assistant does the same through the MCP tools of all three apps: `import_levels`, `import_offers`, `get_unsent` then `mark_sent`, `course_for_skill`, `record_proof`. On an assistant's word, a validated level always waits for the person. The panels give the request to copy.
