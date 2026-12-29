# The market

## Counting
`readAllBoards` reads each public board once (Greenhouse, Ashby, Lever) and sorts every posting for all maps. A posting belongs to a map when its title fits one of the jobs (`sorter` in `maps.ts`, `sortAI` for the AI map). The same job in several cities counts once.

`demand.ts` counts a skill when the posting uses one of its search words. One company counts for at most 12 postings per job, so a large employer cannot decide the result. The share is shown per job and for the whole map.

This measures words, not intentions, and mostly American technology companies. The README says so to the user.

## Trends (`market.ts`)
Each count is kept as a small file. A movement compares the latest count with the one closest to 28 days before it, and is shown only when it is real:

- counts at least 6 days apart, on the same length of time;
- the same companies on both sides, and the same search words (a fingerprint of `terms` is stored);
- at least 30 postings a side, a change of 2 points, and z of 3 or more, because dozens of skills are compared at once.

Hence no arrow before the second weekly count. That is wanted. The same movements make the [letter](letter.md) of each person.

## Weekly update (`weekly.ts`)
`isDue`: 7 days since the last count, 6 hours since the last try. It runs from the open app (every hour it looks), from the daily task, from the button, or from `npm run update`. In order: save every count, open the links again, then with an API key and if allowed, look for new skills in the newest postings (`scout`). A suggested station waits in "This week" until somebody accepts it.
