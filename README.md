<div align="center">

# Skills Map 2026

**Every skill that jobs really ask for, drawn like a metro map.**<br>
One line per theme, one station per skill, and a source by a recognised expert for every point to learn.

![Node 24](https://img.shields.io/badge/Node-24+-00843D)
![TypeScript, no build](https://img.shields.io/badge/TypeScript-no_build_step-0A2F8F)
![MCP server, 56 tools](https://img.shields.io/badge/MCP_server-56_tools-C13F8E)
![124 tests](https://img.shields.io/badge/tests-124-FFCE00)

[Start it](#start-it) · [What you can do](#what-you-can-do) · [How it works](#how-it-works) · [MCP server](#connect-the-mcp-server) · [Limits](#limits-to-know)

<img src="docs/images/map.png" alt="The AI map: ten coloured metro lines, from Software craft to Working with customers, with 85 stations" width="100%">

</div>

## Why it exists

Most skill roadmaps are one person's opinion, and they get old. This one is **counted**. It reads real job postings, measures how often each skill is asked for, and draws the result. Then it teaches each skill with sources whose page was opened and checked.

One rule holds it all together: **nothing on screen is invented.** A percentage comes from postings you can open. A title, an author and a date are read on the page. When there is no evidence, the app says less.

| Map | Stations | Points to learn | Links | Postings counted |
|---|---:|---:|---:|---:|
| AI | 85 | 510 | 1,071 | 711 |
| Software | 50 | 297 | 593 | 726 |
| Cybersecurity | 45 | 264 | 425 | 201 |
| Marketing | 35 | 210 | 301 | 357 |

Count of 24 December 2026, on the public job boards of 78 companies. Some skills, such as Python, are on several maps.

## Start it

You need [Node 24](https://nodejs.org) or newer. [Docker](https://www.docker.com/products/docker-desktop/) is only needed for profiles.

```
git clone https://github.com/Ruldane/alive_roadmap.git
cd alive_roadmap
npm install
npm start
```

Open **http://localhost:4322**. The app starts its own database in Docker.

Everything else is optional, and the app works without it:

| You have | You get |
|---|---|
| Node alone | the four maps, the lessons, the sources, the demand figures |
| + Docker | profiles, personal roadmaps, offers, projects, proofs |
| + an Anthropic API key | the teacher, quizzes, finer plans, project reviews, new skill proposals |
| + [Claude Code](https://code.claude.com) | articles chosen for you every day, and control of the whole app by talking to it |

## What you can do

### Open a station and learn it

<table>
<tr>
<td width="62%" valign="top"><img src="docs/images/station.png" alt="The station RAG and document processing, open next to the map"></td>
<td width="38%" valign="top"><img src="docs/images/learn.png" alt="What to learn: each point is followed by its sources and the exact words to look for"></td>
</tr>
</table>

Each station says what the skill is, what it is for, what to learn, an example, the common mistake, and how to tell that you know it. Dotted lines show what to learn first.

**Every point has a source that teaches it**, with the exact words to find on the page. At the bottom, the station lists the real postings that ask for the skill.

### Build your own roadmap

<img src="docs/images/profile.png" alt="The roadmap of a made-up person called Alex, towards AI Engineer: known stations are filled, the route is numbered" width="100%">

The general map belongs to nobody. Create a profile, and you get a personal copy where you mark what you know. (Alex, above, is made up.)

- **A route to a job.** Choose one from the map or type your own. The route puts the skills you miss in the right order, with a rough number of weeks.
- **A route to a project.** Describe what you want to build, and get the stations it needs.
- **Your offers.** Paste job postings. The app names the one skill that brings you closest to most of them.
- **Proof.** Build a small project for a skill and give its GitHub address. When the code shows every criterion, the station turns gold.
- **Articles.** Three or four recent ones a day, chosen for your jobs and projects.

### Change field, or read it on a phone

<table>
<tr>
<td width="60%"><img src="docs/images/security.png" alt="The cybersecurity map, with nine lines and 45 stations"></td>
<td width="20%"><img src="docs/images/phone-lines.png" alt="On a phone, each line becomes a vertical strip"></td>
<td width="20%"><img src="docs/images/phone-station.png" alt="A station on a phone"></td>
</tr>
</table>

## How it works

<img src="docs/images/how-it-works.png" alt="Job boards are counted every week and web pages pass the link rules: both feed the general maps. The web app and the MCP server read those maps, and the profiles kept in Postgres. You use the app in the browser, your AI assistant uses the MCP server." width="100%">

### 1. Demand is counted

The app reads the public boards of 79 employers and keeps the postings of the last six months. A posting belongs to a job when its title fits. A skill is counted when the posting uses one of its usual terms.

One company counts for at most 12 postings per job, so a large employer cannot decide the result. The app shows the list of postings behind every figure, with their links.

The count is made again every week. An arrow for "more asked" or "less asked" appears only when two counts can be compared fairly and the change is clear, so there is none before the second count.

### 2. A link has to earn its place

The same code checks every link, whether it comes from you or from an AI assistant:

<img src="docs/images/link-rules.png" alt="A new link passes four checks before it is on the map: who, when, how many, where. One no is enough to refuse it." width="100%">

- **Who.** The page belongs to someone on the list of recognised experts.
- **When.** It opens, and shows a date from the last 24 months.
- **How many.** A video has at least 10,000 views. A Udemy course has at least 10,000 reviews and an update in the last 12 months.
- **Where.** The words that teach the point are on the page. For a video or a course, the chapter is named.

The four lists hold 190 experts and organisations, each with the reason it is there. The tests fail if any point of any station is left without a source.

### 3. The map and the people never mix

The maps are plain JSON files: you can read them, compare them in git and repair them by hand. The last 30 versions are kept in `data/history`. Profiles are in Postgres, on your computer, and git never sees them.

The web app and the MCP server can write at the same time. Both go through the same code, which takes a lock, checks the whole change, then writes it in one step. The app watches for changes, so what an assistant does **appears on the open page by itself**.

### 4. AI helps, and code checks it

| Claude does this | The code checks this |
|---|---|
| plans a route or a project | only real stations, prerequisites added, order computed |
| reads a job posting | each quote is really in the posting |
| proposes a new skill | quotes from real postings, asked for by at least 6 companies and 2% of postings |
| reviews your project | each quote is really in the file |

A proposed skill waits for your yes. Nothing is added to a map by itself.

### The code

About 5,000 lines, no framework, no build step. Node runs the TypeScript directly, and the page is plain JavaScript that draws the map in SVG.

```
src/        server.ts (web app), mcp.ts (MCP server), daily.ts and weekly.ts (updates)
            store.ts and people.ts are the only doors to the data
public/     the page: net.js computes the lines, map.js draws them
data/       the four maps, their experts, and the postings that were counted
docs/       one short file per part of the project
test/       124 tests, with a real MCP client and an in-memory Postgres
```

To go further, read [the architecture](docs/architecture.md), [the design decisions](docs/design.md), [the source rules](docs/sources.md) and [how the market is counted](docs/market.md).

## Connect the MCP server

Everything the page can do, an assistant can do, or nearly. The server needs no API key. Replace the path with yours.

**Claude Code**, for all your projects:

```
claude mcp add --transport stdio --scope user ai-roadmap -- node "/path/to/alive_roadmap/src/mcp.ts"
```

**Claude Desktop** and other clients that use a JSON file:

```json
{
  "mcpServers": {
    "ai-roadmap": {
      "command": "node",
      "args": ["/path/to/alive_roadmap/src/mcp.ts"]
    }
  }
}
```

On Windows, write the path with forward slashes: `C:/Users/you/alive_roadmap/src/mcp.ts`.

Then just talk to it:

- "Create a profile for me. I want to become an AI Engineer and I have 8 hours a week."
- "I want to build an assistant that answers customers from our help pages. Make me a roadmap for it."
- "Here is a job posting. Which skills am I missing?"
- "Add a skill about browser agents, with three good sources."

The 56 tools read the maps, manage profiles, jobs, projects and offers, record proofs, and add skills, sources or a whole new field. The list is in [docs/mcp.md](docs/mcp.md).

## Turn on the options

### AI inside the app

Copy `.env.example` to `.env`, put your Anthropic API key after `ANTHROPIC_API_KEY=`, and start the app again.

The features use Claude Opus 5.6. They stop when a session has spent `MAX_SPEND_USD`, 3 dollars unless you change it. If the model declines a request, another Claude model may answer. Opus 5.6 requires an account with standard 30 day data retention.

### Articles every day

While the app is open, it looks for articles by itself when Claude Code is installed. To get them with the app closed:

```
npm run daily:on          every day at 08:00, or: npm run daily:on 07:30
npm run daily:status      is it on, and when is the next run
npm run daily:off         stop it
```

On Windows this creates a scheduled task. On macOS and Linux it prints the line to add to `crontab`. Claude Code uses your own subscription. In that run it can only search the web and use four tools of this server, with no access to your files.

### Two companion apps

The code can also keep skills in step with Tremplin and Resume Studio, two separate local apps for learning and for job applications. You do not need them. See [docs/proof-and-neighbours.md](docs/proof-and-neighbours.md).

## Privacy

- The app listens on `127.0.0.1` only, and refuses requests that come from another website.
- Your API key stays in `.env`. It is never sent to the page, printed or saved elsewhere.
- Profiles, offers and marks stay in your own database. They leave it only when you use a feature that needs it: a call to Claude, the daily search, or the companion apps if you switch them on.
- `.env`, profiles, backups and the full text of postings are not in git.

## Limits to know

- **This is not the whole job market.** The boards belong mostly to technology and AI companies, many of them American. A field they do not hire for, such as cooking, needs other boards.
- **Counting words is a good measure, not a perfect one.** A posting can ask for a skill in unusual words.
- **The AI features inside the app have not been tried with a real key.** They are tested with prepared answers.
- **What a video teaches is judged from its chapters and description**, because a program cannot read the transcript.
- **Udemy pages are not checked again each week**, because Udemy refuses automatic reading.
- **The lessons were written with AI and reread**, but not every code example was run.
- Some sources are partly paid. The app says so when the page showed it.

## Work on it

```
npm test          all the tests, in about 20 seconds
npm run check     the types
npm run update    count the postings and open every link again, now
```

Start with [AGENTS.md](AGENTS.md): it gives the rules of the project, and says which file of `docs/` to read before you change something. To add a field of work, follow [docs/maps.md](docs/maps.md).

To save the profiles: `docker compose exec db pg_dump -U roadmap roadmap > people.sql`. Careful, `docker compose down -v` deletes them all.

## License

The code is under the [MIT license](LICENSE). The typefaces, Sofia Sans and JetBrains Mono, are under the [SIL Open Font License](public/fonts/OFL.txt). The pages, videos and courses the maps link to, and the short quotes from them, belong to their authors.
