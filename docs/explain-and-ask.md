# Explain it yourself, and ask your map

Two places where the person writes and Claude reads. Neither one changes a mark.

## Explain it yourself (`teachback.ts`)
At the bottom of each station, the person explains it in their own words, in any language. Claude compares this with the points of the lesson. Each point is clear, partly there, wrong or missing, with one sentence, and one thing to look at next.

`check` holds the rule: every point once, and whatever is not missing comes with words of the person, looked up in their text. The page shows these words, so a judgement can always be compared with what was said.

The last tries stay at the station. One that a project took from a field map has the same tries in both places. Without a profile, the reading is shown and not kept.

Over MCP: `get_explanation` gives the points and the past tries, `record_explanation` keeps what the assistant found. The assistant should not show the points before the person has tried.

## Ask your map (`askmap.ts`)
In the Today menu: a question in plain words, answered from what the app holds. `picture` makes one summary: the jobs and their routes, every skill of the person's maps with its mark and its share, projects, offers, the last sessions, and what the last letter counted. No name, and no text of an offer or of a document.

Claude reads it and has no tool, so it cannot search and cannot change anything. It must say when the summary does not hold the answer. The stations it names are looked up: one that does not exist is left out, the others open with a click. The conversation stays on the page until it is closed, and the last six messages go with a new question.

Over MCP, `get_whole_picture` gives the same summary, and the assistant answers by itself.
