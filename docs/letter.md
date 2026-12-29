# The letter from the market

Once a week, what employers ask for more or less, and what it changes for one person (`letter.ts`, `public/js/letter.js`). It is in the Articles menu, above the reading lists.

## The facts come first
`Letters.facts` reads the movements that [market.md](market.md) has already judged real, on every map where the person has a job, or a project with a station of that map. For each skill: the shares before and after, for all jobs and for theirs, whether they know it, and which of their jobs and projects need it. What concerns them comes first, 30 skills at most.

A job the person added by its own name has no movement of its own: the one of the whole map is shown.

## Then the words
Claude gets the facts and writes an opening, a sentence for the skills that matter, and one skill to look at first. `checkWords` refuses:

- a skill that did not move;
- a number that is not in the facts;
- a first skill that the person knows already.

A refused answer gets one more try with the reason. After that, or when Claude does not answer, the app writes the letter alone: the same facts, in dry sentences. When nothing moved, the letter says so, and Claude is not asked.

## When it comes
Two counts are needed. Before the second one the page gives the date of the next, and `write` refuses.

The open app looks every hour (`whenDue` in `server.ts`). A letter is due when a map of the person has a newer count than their last letter. The switch is `letter`, one for each map, in "This week". There is one letter a day at most: written again, it takes the place of the first.

The name of the person is not sent. The names of their jobs and projects are.
