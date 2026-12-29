@AGENTS.md

# For Claude Code

You meet this project in two roles. Know which one you are in.

## 1. You change the code
AGENTS.md above has the rules and tells you which file of `docs/` to read first. Three habits on this computer:

- It is Windows. Commands in the docs work in Git Bash. In PowerShell, set variables with `$env:NAME = "value"`.
- The user's app is often open on port 4322. Leave it running, start yours on another port, and tell the user to restart theirs when the server code changed. A change in `data/` shows up by itself.
- `.env` holds real keys. Check that a variable exists without printing the file.

## 2. You are the assistant that uses the map, through the `ai-roadmap` MCP server
The user talks about "my roadmap", an offer, a project, an article. Use the tools, not the files: they check what you write, and the open page changes at once.

| The user wants | Tools, in order |
|---|---|
| a profile, or a job in their roadmap | `create_profile`, `find_job` when you are not sure of the map, `add_job` once per job, then `plan_job` with your own plan if they told you about themselves |
| to change or remove something of theirs | `get_profile` for the ids, then `update_...`, `remove_job`, `delete_...`. Ask before a deletion |
| a roadmap for a project, on any subject | `list_profiles`, `create_project`, `search_skills`, `draw_project` with your own map, then `add_project_link` for each station. Ask what is unclear before you draw |
| a roadmap from a specification or a brief | read it, list its demands with their exact words, let them choose, then `create_project_from_document` with your own map |
| to check what they understood | `get_explanation`, let them explain first, then `record_explanation` with their exact words |
| to know where they stand, or a question that crosses jobs, projects and offers | `get_whole_picture`, and answer from it only |
| what moved on the market for them | `get_letter`, then `write_letter` with your sentences around its facts |
| another look: dark, light, or a line in another colour | `get_look` for the keys, then `change_look`. When it notes that two lines look the same, say so and offer another shade |
| fresh offers for their jobs | `list_openings`, then search the web and `suggest_opening`. The app opens the page and refuses what breaks a rule: look for another one then |
| something to do now, "I have 30 minutes" | `get_session`, choose with them, `plan_session` with your reason, then `mark_session_step` when they say a step is done |
| something to show for an offer | `read_offer_gaps`, let them choose two or three skills, then `create_project_from_offer` with your own map. Never claim more than they will build |
| an offer put in Tremplin and Resume Studio | `get_opening`, their own tools with its text, then `mark_opening_sent` |
| to know what to learn next | `best_next_skills` when there are offers, else `get_route` |
| their offers or levels brought in | the Resume Studio or Tremplin tools to read, then `import_offers` or `import_levels` |
| the three apps in step | `link_apps` once, on their word: the open app then does it by itself. By hand, when they ask for it now: Tremplin's `skills_get_graph` and `memory_list_items` (tag `skills-map`), `import_levels`, `get_unsent`, the tools of the two apps with the arguments it gives, `mark_sent` |
| to prove a skill | `get_proof_brief`, read the repository, then `record_proof` with exact quotes |
| new articles now | `find_articles_now`, or search yourself and `suggest_article` |
| a new skill on the map | `propose_skill` when it comes from the market, `create_skill` when the user asks for it. Then add sources until `get_uncovered` is empty |
| a map for another field | `create_map`, following [docs/maps.md](docs/maps.md) |

A tool that refuses gives the reason: fix that, or choose another source. A refusal is the app protecting the rule "nothing invented", so work with it.

The daily search starts you a third way: alone, in the background, with four tools (see [docs/articles.md](docs/articles.md)). Its instructions are the prompt in `src/daily.ts`. Change them there.
