# Projects

A roadmap for anything: cooking, a tool for a company, an application on Kubernetes. A project belongs to a person, not to a field (`projects.ts`, up to 40 for each person).

## What it holds
The words of the person, hours a week, and a small map of lines and stations in the order to learn them. A station has a reason, hours, a lesson and up to 8 links.

A station can come **from** a field map (`from: "software/docker"`). Then its lesson and its sources are read there, and its mark is the one of the person's profile: known in one place is known in the other. The others keep their own mark in the project.

## How it is made (`build.ts`)
A build takes the project, so two never run together, then works in the background. The page shows the step.

- With an API key, Claude answers with the map and its links in one go.
- Without one, Claude Code does it with the subscription: `draw_project` puts the map on the screen, then `add_project_link` adds the sources one by one. Five to ten minutes in all.
- Over MCP, an assistant uses the same two tools with its own plan.

Drawing again keeps the marks and links of the stations that keep their name.

## From an offer (`fromoffer.ts`)
A project can start from a fresh offer (`fresh:12`) or from one the person brought (`kept:ai:acme`). It is one small thing to build that shows what the offer asks for and the person cannot show yet.

1. `readOffer` lists the skills the offer names, with its own words. What is not marked as known comes first. A fresh offer is read with the usual words of each skill, at no cost.
2. The person chooses up to five, and says how many weeks they have.
3. Claude draws the map with the offer in front of it. Some stations teach, and use the field map where it has the skill. The others build, and say in `proves` what their result shows.

`checkOffer` refuses a map when a chosen skill is shown by no station that builds something, when a station of a field map claims to prove one, or when the hours do not fit in the time (10% more is allowed). With an API key, Claude gets one more try with the reason.

The tab "The offer" says where each thing is shown. It counts one only when the person marks such a station as known. The project never says more than what is built, and it does not look for other offers. An offer has one project at a time.

## What the code checks
- Real lines, no station twice, nothing that waits for itself.
- A link is opened by the app, which reads title, author and date. A link of Claude that does not open is refused. A link of the person is kept, and says that the page could not be read.
- An old page is allowed, and its date is shown. The strict rules of [sources.md](sources.md) are for the field maps only.
- An address of this computer or its network is refused.

## Privacy
A project stays in Postgres on this computer and goes to Claude to be drawn. Each prompt forbids its name and details in a web search.
