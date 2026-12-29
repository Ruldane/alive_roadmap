# People, routes and projects

A person has one name and one `Profile` per map (`profiles.ts`). The page opens on the general map; choosing a person shows their marks.

## Marks
`unmarked < learning < known < proven`. `has()` is true from `known` on. A person can set the first three. `proven` comes from a review that passed, or from a level validated in Tremplin. An import can raise a mark, never lower one.

## Two kinds of roadmap
- **Route to a job** (`planRoute` in `coach.ts`): one for each job in `Profile.jobs`, up to 20 per map. Adding a job plans its route from the demand at once, which costs nothing. "Plan it again" may use Claude, and `plan_job` takes the plan of an assistant. `offersRoute` is one more, towards all the open offers.
- **Project** (`planProject` in `projects.ts`): up to 12 per map. The person describes what they want to build. Claude chooses the stations, Claude Code does it over MCP with `plan_project`, or the words of the description do when there is no key.

Whoever chooses, `toStops` keeps only real stations, leaves out what is known, adds the missing prerequisites and puts everything in order. `missing` lists what the project needs and the map does not have.

Both kinds share the same marks: learning Python for one project counts for all.

## Which jobs fit a map
`Aim.id` is a job of the map, or `my-<name>` for a job the person added by its name. The second kind never appears on the general map.
- **The rule** (`Atlas.fit`): at least 8 real postings of this map, at 4 companies or more, carry the title. Otherwise the job is refused, with the maps where it fits. This is why a cook cannot enter the AI map, and nobody keeps a list of allowed jobs.
- **Reading a title** (`titles.ts`): every word of the name, in any order. Spellings and synonyms are one word (full stack and fullstack, developer and engineer), and seniority is ignored. When this catches wrong postings, `titles` gives the exact words, with the rules of `match.ts`.
- **Its numbers** (`Store.role`, `Store.share`) are counted in the postings that match, like those of a job of the map. Two names that companies use for one job count the same postings: Full-Stack Developer and Full-Stack Engineer are nearly one route.

A profile written when there was a single job (`job`, `route`) is changed by `upgraded` when it is read.

## Offers
A posting pasted in the page, or read from Resume Studio, becomes an `Offer` with the stations it asks for (`must`, `asked`, `plus`). `nextBest` ranks the missing stations: how many open offers ask for it, and for how many it is the last one missing. An offer with one gap left weighs more than one with ten.

## Privacy
Project descriptions, offers and marks stay in Postgres on this computer. They leave it only for the Anthropic call that plans or reads them, or for Claude Code in the daily search. The search prompt forbids any project detail in a web search.
