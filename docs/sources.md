# Sources and coverage

A source is a link plus what was read on the page. The caller gives the address and a note. Title, author, date, views and reviews come from the page itself (`look` in `verify.ts`).

## What gets in (`refusal` in `rules.ts`)
- The site or the YouTube channel belongs to somebody in `experts.json`.
- The page opens, and shows a date less than 24 months old. Documentation without a date can use the GitHub history of its source file (`dateSource`).
- A video has at least 10,000 views.
- A Udemy course has at least 10,000 reviews and an update in the last 12 months. Udemy refuses automatic reading, so a person or an assistant with a browser reads the page and gives `seen_in_browser`.

An expert enters only with a proof: a page on another site that names them.

## Coverage
Each station has 4 to 6 points in `lesson.learn`. A source says which ones it teaches:

```json
{ "url": "...", "covers": [{ "point": 2, "where": "How to choose a chunk size" }], "more": false }
```

- `where` is a heading or a short phrase copied from the page. The store opens the page and refuses words that are not on it. For a video or a course, it is the chapter, because their transcripts cannot be read.
- **Teaches** means that a reader who does not know the point understands it after that part. A mention does not count.
- `more: true` is "Read more": deeper reading that no point depends on.
- `gaps(skill)` in `schema.ts` lists the points left open. A source whose last check failed covers nothing, so a dead link opens a gap. The panel "This week" shows links with a problem.
- Changing `lesson.learn` keeps the coverage of the points whose text did not change, and drops the others.

To close a gap: `get_uncovered`, search, read the page, then `add_resource` with `covers`, or `set_coverage` when a source that is already there teaches it.

## Weekly check
`recheck` opens every link again. YouTube is asked slowly. A site that refuses for a moment (429, 503) keeps its last good state.
