# Fresh offers

Up to five offers a day for each job of a person, in the Offers tab of that job (`openings.ts`).

## The rules (`refusal`)
Checked on what the job page says, never on what Claude says:
- published in the last 24 hours. When the page gives only a day: today or yesterday
- fully remote, and open to France, Europe, EMEA or the whole world
- a yearly or monthly salary shown, from €65,000 a year. Other currencies follow the daily rate of the European Central Bank
- written in English or French, with no other language required
- its title belongs to the job, by the same rule that counts postings

One missing fact is a no. Most days have few offers that pass, and nothing is shown to fill the gap.

## Never twice
An offer goes to one job of the person, the one that has the fewest today. The same address, or the same title at the same company, never comes back: not in another job, not another day, not after "Not for me". An offer stays on the page for 7 days.

## The search (`findOpenings` in `daily.ts`)
1. The app reads Jobicy, Himalayas and the boards that the weekly count reads. This costs nothing and takes a few seconds.
2. For the jobs that still have fewer than three, up to five in a run, Claude Code searches the web and calls `suggest_opening`. The app opens each page and reads the `JobPosting` data that companies write for search engines.

It runs once a day, with the button, or when an assistant is asked: `find_openings_now`, or its own search with `suggest_opening`. The switch is `offers` in `settings.json`, "Fresh offers" on the page. A project gets offers only when it names a job.

## Making a project from one
"Make a project from it" turns an offer into something small to build and show: see [projects.md](projects.md).

## Sending one
"Send to Tremplin and Resume Studio" sends the text the app holds, one call for each app (see [proof-and-neighbours.md](proof-and-neighbours.md)). With a token the app calls directly. Without one Claude Code does, or Codex when Claude Code is missing, signed out or out of its limit, and never after a call that may have been made. The click is the approval here. Tremplin may still ask for its own. Nothing goes to an employer.

An assistant connected to the three servers can do the same: `get_opening`, the tools of the other apps, then `mark_opening_sent`.
