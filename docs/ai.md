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
| route to a job | only real station ids, prerequisites added, order computed by the code |
| map of a project | real lines, no station twice, no circle, a station of a field must exist there. Each source is opened by the app |
| reading a posting | each quote must be in the posting |
| scout | quotes must be in real postings, and the skill in at least 2% of them, at 6 companies or more |
| new station | each source goes through the same door as any link. The place where it teaches a point must be on the page. A point nobody teaches is left out of the lesson |
| reading a document | a demand is dropped when its words are not in the document |
| explanation of a person | every point once, each judgement with words found in their text |
| letter from the market | no skill that did not move, no number that was not counted |
| question about the map | a station that does not exist is left out |
| proof | each quote must be in the file |
| quiz | the options are shuffled, because models favour one position for the right answer |

## Claude Code instead of the key
`claudecode.ts` starts Claude Code with the subscription of the user, for the daily articles, the fresh offers and the projects. It gets the web, the few MCP tools named by the task, and one target to write to. It has no files and no commands, and never the API key. The same checks apply: they are in the tools, not in the prompt.

`ClaudeCode`, in the same file, is a `Model` like the one of the key: one question, one answer, with no tool at all, no web and no file. Without a key it reads explanations and documents, writes the letter and answers questions. It takes 5 to 10 seconds. The teacher, the quizzes and the reviews still need the key.

## Prompts
They live next to the function that uses them. They all ask for plain precise English, short sentences, no hype, no em dashes. Outside text goes inside tags, with the sentence that it is data.
