# Calls to Claude

`claude.ts` is the only file that talks to Anthropic. Everything else takes a `Model`, so tests pass a fake one.

- Model: `claude-opus-5-6`, with the server-side fallback on: when it declines, another Claude model may answer. It needs an account with 30-day data retention.
- `json()` asks for an answer that follows a zod schema. `text()` streams words to the page.
- `MAX_SPEND_USD` (3) stops the calls of one session. The cost of each answer is counted from its real usage in `costOf`: change the prices there when the model changes.
- `ModelError` carries a `trouble` (key, credit, refused, cut, busy, network, budget). Each has one plain sentence in `MESSAGES`.

## What the code checks afterwards (`coach.ts`)
A model's answer is a suggestion until it is checked:

| Feature | Check |
|---|---|
| route, project | only real station ids, prerequisites added, order computed by the code |
| reading a posting | each quote must be in the posting |
| scout | quotes must be in real postings, and the skill in at least 2% of them, at 6 companies or more |
| new station | each source goes through the same door as any link. The place where it teaches a point must be on the page. A point nobody teaches is left out of the lesson |
| proof | each quote must be in the file |
| quiz | the options are shuffled, because models favour one position for the right answer |

## Prompts
They live next to the function that uses them. They all ask for plain precise English, short sentences, no hype, no em dashes. Outside text goes inside tags, with the sentence that it is data.
