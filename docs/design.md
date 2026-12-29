# Living AI skills roadmap: design

Decided with the user on December 24, 2026.

## Intent
See every skill that 2026 AI jobs in tech ask for, learn each one from recognised experts, and know what is left to learn. It must look good, and nothing in it may be invented.

## Decisions by the user
- **Form:** a metro map. One coloured line per theme, one station per skill. Choosing a job lights up its route. On a phone, each line becomes a vertical strip map.
- **AI, all four roles:** a teacher on each skill (explain differently, answer a question, three questions before "I know it"), a personal route (target job + hours per week), a job-posting reader (paste a posting, see the gaps), and a scout that proposes missing skills. The scout never adds anything without a yes.
- **Living:** the app re-reads the job boards, recounts demand and re-checks the links (by itself every week since the second version).
- **Size:** about 80 skills.

## Decisions by the builder
- **Standalone app**, not tied to Tremplin (the brief left this open; the task asks for a local app). The MCP server makes a later connection easy.
- **Same stack as Nowhere:** Node 24 running TypeScript directly, no build step, no framework. One JSON file is the roadmap, so it can be read, copied and repaired by hand.
- **Demand is counted, not guessed.** Public job-board APIs (Greenhouse, Ashby, Lever) give full postings. Each skill carries patterns; its demand for a job is the share of that job's postings that match. The app stores which postings were read (company, title, link, date), not their text.
- **A resource is a link plus the evidence read on the page:** title, author, date, views or reviews, day checked, and how it was checked. No evidence, no resource.
- **Recognised experts are a list** (`data/experts.json`), each with the reason they are on it and where they publish. A link that does not belong to someone on the list is refused.
- **Udemy** refuses automated reading. Its pages are read in a normal browser, and are marked that way. The app does not try to get around the block.
- **App and MCP server share one store module.** Writes take a lock, re-read, validate, then replace the file in one step. The app watches the file, so a change made through MCP appears on the open map.

## Second version, same day

**Asked for by the user**
- A general map that updates itself every week and proposes new skills, and is never filled with personal marks. A personal map per profile that advances.
- Other fields next to AI, each with its own map: cybersecurity, software, marketing. Others can follow.
- Every point of a skill covered by its sources, always. A gap is closed with a video or a tutorial, never shown. More advanced sources go under "Read more".
- A profile is a person who keeps all their roadmaps, in a Postgres database in Docker.
- A roadmap can start from a project the person describes, not only from a job.
- One person can go to several jobs on one map. A job must be coherent with the map: the user's example is a cook, who has no place on the AI map. The postings decide, not a list.
- **The three apps in step** (December 25): every skill learned in Tremplin updates the roadmap, every skill learned in the roadmap updates Tremplin, and Resume Studio follows. One switch per person replaces a click per level or per skill.
- An Articles tab: three or four recent English articles a day for each roadmap, with a box to tick. Claude Code looks for them without anybody doing anything.

**Chosen by the builder**
- **Maps in files, people in Postgres.** A map can be read, compared in git and repaired by hand. People's data changes from two programs at once and must not be lost.
- **A person's roadmap is one JSON document per map**, not twenty tables: it is always read whole, and grows without migrations.
- **Coverage is proved with words from the page**, so that neither an AI nor a person can claim it lightly. Transcripts of videos cannot be read, so chapters and descriptions count for them, and readable pages are preferred.
- **Daily articles use the Claude Code subscription** in a restricted run, not the API key: no extra bill, and no access to anything but the web and four tools.
- **Trends need two counts and a high bar.** Dates of postings could have given arrows on the first day, but old postings that were closed are missing from the boards, so those arrows would have been wrong.
- **Gold comes from code, not from a click**: a review with quotes that the app looks up.
- **"To learn" stays here.** It is a plan. Only what is known or proven is told to the other apps, and always as declared: Tremplin gives its validated level through its own quiz.
- **Claude Code as a messenger** when there is no token: the user asked for everything to work without them, and it is already connected. It costs a little of the subscription, so a token still comes first.
- **The other apps keep their approval step.** Everything sent waits there for a yes, so the switch cannot put a wrong line in a CV.
- **Fields start near technology**, because the job boards that can be read are those of technology companies.

## Third version, December 28 and 29, 2026

**Asked for by the user**
- A roadmap for anything, not only a job: learning to cook, a big project for a company. It is made from a prompt, on the page or through MCP. Sources come from Claude or from the person.
- Menus that are clearly apart. Not everything in one list, as before.
- For each job, an Offers tab with three to five offers of its own: published in the last 24 hours, fully remote, possible from France, in English or French, from €65,000 a year. Nothing is shown when nothing passes. The same offers must not come back in every job.
- One button that puts an offer in Tremplin and Resume Studio, carried by Claude Code or Codex.
- A professional design, and an MCP tool for everything new.

**Chosen by the builder**
- **A project has its own small map** instead of a selection of stations of a field: cooking has no field here. A station that a field map already has is taken from there, so what is known counts in both places.
- **The strict rules for sources stay on the field maps.** A project may use an old page: the date is shown, not judged. The app still opens every page.
- **The app checks the rules of an offer on the page itself.** What Claude says about an offer does not count. No salary on the page means no offer, so most days have few.
- **An offer belongs to one job for good**, by address and by title and company. This is a rule of the database class, not a wish in a prompt.
- **The click on Send is the approval.** One run makes one call to one tool, and the text is the one the app holds.

## From an offer to a project, December 29, 2026

**Asked for by the user**, from a list of six ideas: what is missing for an offer becomes a small project that proves it.

**Chosen by the builder**
- **Learning is not proof.** A skill counts as shown only by a station where something is built, and the code refuses a map that skips one.
- **The words are those of the offer**, found or checked by code. The person chooses the skills: Claude does not decide what they lack.
- **It must fit in the time.** An application does not wait three months.

## The session of the day, December 29, 2026

**Asked for by the user**, from the same list: say what to do in 30 or 60 minutes, all jobs and projects together.

**Chosen by the builder**
- **One station for each session.** Three half subjects teach less than one point that is finished.
- **The app chooses at once and without a key.** A person with 15 minutes does not wait for a run of Claude Code. With a key, or over MCP, Claude weighs the same list.
- **The time is a plan, not a fact about a page.** Most pages do not give their length, so nothing says it.
- **A menu of its own, first in the bar.** It belongs to no job and no project.

## The last four ideas and the dark look, December 29, 2026

**Asked for by the user**
- The rest of the same list: explain a skill in one's own words, start a project from a document, a weekly letter from the market, a question box about one's own map. Each with its MCP tools.
- The list on the left of Maps follows the open profile. Light, dark and system looks.

**Chosen by the builder**
- **All four work without an API key**, through the Claude Code of the user, in a run that has no tool at all.
- **A judgement shows the words it comes from.** "Wrong" next to a sentence the person never wrote would be worse than no answer.
- **A document gives demands, not stations.** The person sees what was understood before anything is drawn, and the code holds the map to it.
- **The app counts, Claude writes.** A letter with a wrong number is worse than a dry one, so the dry one is always possible.
- **The question box reads and never acts.** Changes stay where their buttons are.
- **Light stays the first look.**

**Asked for afterwards by the user**: the look and the colours of the lines, over MCP.
- **They are kept with the person**, because an assistant cannot reach a browser. The general map keeps its colours for everybody.
- **The page protects reading.** One colour is chosen, and the code finds the one for the dark and the ink on top. Fonts and sizes are not settings.

## Not included
Accounts and passwords (a profile is a name on this computer), hosting, a mobile app, automatic additions to a map.
