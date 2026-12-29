# The session of the day

`src/session.ts`, `public/js/today.js`. The person says how much time they have, from 10 minutes to 3 hours, and gets one session: one station, cut in steps.

## What can be chosen
`Sessions.choices` reads everything the person goes to, on every map:
- the next two stations of each route: jobs, and the offers they keep. A job without a route follows what its postings ask for,
- the next two stations of each project whose own needs are known.

A station that serves several goals is one choice, with all their names. `ai/rag` is a station of a field map, `projects/<project>/<station>` one that only a project has.

## Which one comes first
Points are added, and the best sum wins:

| | |
|---|---|
| already begun in a session | +4 |
| the project answers an offer | +2 |
| in a project | +1 |
| marked as learning | +1 |
| each goal it serves, six at most | +0.5 |
| the last two sessions were on it, or it is learnt and checked | -9, in place of the +4 |

With an API key, Claude chooses from this list instead, and says why. An answer that is not on the list, or a call that fails, falls back on the sum: a session always starts. Over MCP, the assistant passes `station` and `why`.

## The steps
`steps()` fills the time exactly.
- **Learn**: points of the lesson that are not done yet, 20 to 30 minutes each when there is time. On a field map, each comes with the place where a source teaches it (`covers`). In a project, the sources belong to the station, so they come with the first point.
- **Try it**: the example of the lesson, when time is left.
- **Check**: the three things of the lesson. Only when no point is left after this session.
- **Read**: one unread article, only if its length is known and takes a third of the time at most.

The minutes are time to spend. They never say how long a source is.

## What a tick means
A point that is ticked does not come back. It is found by its words, so a lesson that changes brings back only what is new. An article that is ticked is marked as read. **A session never marks a station as known**: when every point is done, the page asks, and the person answers.

A session of today where nothing is ticked is replaced by the next one. "Something else" passes over what was already shown.

Sessions are rows of the `sessions` table, one JSON document each.
