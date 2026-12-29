// Keeps one person's roadmap, Tremplin and Resume Studio in step. What is learned in one place reaches the others.
// Tremplin and Resume Studio ask for the person's approval before they keep anything that comes from here.
import { APP_NAMES, approvedFrom, candidateOf, levelsFrom, offersFrom, sameName, sendProof, takeLevels, takeOffers, TAG, type App, type Neighbours } from "./links.ts";
import type { People } from "./people.ts";
import { has, type Profile } from "./profiles.ts";
import { today } from "./rules.ts";
import type { Skill } from "./schema.ts";
import { RoadmapError, type Atlas, type Store } from "./store.ts";

/** Requests that wait for a click in Tremplin come in small groups. The next round sends the rest. */
const PER_ROUND = 20;
export type Unsent = { store: Store; profile: Profile; skill: Skill };
/** The stations Tremplin already knows this person has. */
const inTremplin = (p: Profile) => new Set(Object.values(p.matches).filter((m) => m.skill && m.level !== "learning").map((m) => m.skill));
/** The stations this person learned here and the other app does not know about. "To learn" is a plan, not a skill, so it stays here. */
export function unsent(store: Store, p: Profile, app: App): Skill[] {
  const there = inTremplin(p);
  return store.roadmap().skills.filter((s) => {
    // A reviewed project is news for Resume Studio, even when the skill itself was told before.
    if (app === "resume" && passed(p, s.id)) return !p.proofs[s.id].sent;
    // Resume Studio reads Tremplin by itself: a skill that Tremplin had first is not told twice.
    return has(p, s.id) && p.status[s.id].from !== "tremplin" && !p.sent?.[app]?.[s.id] && (!there.has(s.id) || !!p.sent?.tremplin?.[s.id]);
  });
}
/** Sent, and not seen in Tremplin yet. */
const awaited = (p: Profile) => { const there = inTremplin(p); return Object.keys(p.sent?.tremplin ?? {}).filter((id) => !there.has(id) && !p.left?.includes(id)); };
/** Tremplin drops a request that waits for more than a day, and tells nobody. What was sent two days ago and never came back was refused or forgotten: the person says which. */
export function unanswered(store: Store, p: Profile, now = today()): Skill[] {
  const ids = new Set(awaited(p)), old = new Date(Date.parse(now) - 2 * 86_400_000).toISOString().slice(0, 10);
  return store.roadmap().skills.filter((s) => ids.has(s.id) && has(p, s.id) && p.sent!.tremplin![s.id] <= old);
}
export const passed = (p: Profile, id: string) => (p.proofs[id]?.review?.passed ? p.proofs[id].review : undefined);
const source = (p: Profile, id: string) => { const r = passed(p, id); return r ? `proven by a reviewed project, ${r.repo}` : `marked as known by the person on ${p.status[id].on}`; };
/** The arguments of Tremplin's memory_create_item. */
export const forTremplin = ({ profile, skill, store }: Unsent) => ({ kind: "skill", level: "declared", title: skill.name.slice(0, 120), text: `${skill.lesson.summary}\n\nFrom the ${store.info().name} Skills Map: ${source(profile, skill.id)}.`, tags: [TAG] });
/** The arguments of Resume Studio's import_text_evidence, without the candidate. It says no more than the map knows. */
export const forResume = (list: Unsent[]) => ({ kind: "text_note", title: `Skills Map: skills learned, ${today()}`, text: `Skills this person marked on their own Skills Map. The map does not say whether they come from a job, a project or study: do not present them as professional experience.\n\n${list.map(({ profile, skill }) => `- ${skill.name}: ${source(profile, skill.id)}.`).join("\n")}` });
export const markSent = (store: Store, profile: string, app: App, ids: string[]) => store.changeProfile(profile, (p) => {
  if (app === "resume") for (const id of ids) if (passed(p, id)) p.proofs[id].sent ??= today();
  p.sent = { ...p.sent, [app]: { ...p.sent?.[app], ...Object.fromEntries(ids.map((id) => [id, today()])) } };
});

export async function roadmapsOf(atlas: Atlas, person: string) {
  const { maps } = await atlas.people.find(person);
  return Promise.all(atlas.all().filter((s) => maps.includes(s.info().id)).map(async (store) => ({ store, profile: await store.profile(person) })));
}
/** Sends a station to Tremplin again at the next round, or stops asking about it. The same station on another map follows. */
export async function answerUnanswered(atlas: Atlas, person: string, store: Store, id: string, again: boolean) {
  const name = sameName(store.skill(id).name);
  for (const x of await roadmapsOf(atlas, person)) for (const s of x.store.roadmap().skills.filter((y) => sameName(y.name) === name)) await x.store.changeProfile(person, (p) => {
    if (!p.sent?.tremplin?.[s.id]) return;
    if (again) delete p.sent.tremplin[s.id]; else p.left = [...new Set([...(p.left ?? []), s.id])];
  });
}
/** Everything to send, on all maps. Two maps can hold the same station: it is told once. */
export async function allUnsent(atlas: Atlas, person: string, app: App): Promise<Unsent[]> {
  const mine = await roadmapsOf(atlas, person), told = new Set(mine.flatMap(({ store, profile }) => store.roadmap().skills.filter((s) => profile.sent?.[app]?.[s.id]).map((s) => sameName(s.name)))), out: Unsent[] = [];
  for (const { store, profile } of mine) for (const skill of unsent(store, profile, app)) {
    if (app === "resume" && passed(profile, skill.id)) out.push({ store, profile, skill });
    else if (told.has(sameName(skill.name))) await markSent(store, profile.id, app, [skill.id]); else { told.add(sameName(skill.name)); out.push({ store, profile, skill }); }
  }
  return out;
}

export type Round = { person: string; learned: number; sent: Record<App, string[]>; offers: number; trouble: string[] };
/** One round for the linked person. An app that is closed or not connected is skipped, and nothing is lost: the next round finds what is left. */
export async function sync(atlas: Atlas, people: People, apps: Neighbours, { offers = true } = {}): Promise<Round | null> {
  const person = (await people.list()).find((p) => p.linked);
  if (!person || !(apps.tremplin.ready || apps.resume.ready)) return null;
  const out: Round = { person: person.id, learned: 0, sent: { tremplin: [], resume: [] }, offers: 0, trouble: [] };
  const step = async (app: App, run: () => Promise<void>) => { if (apps[app].ready) try { await run(); } catch (e) { if (!(e instanceof RoadmapError)) throw e; if (!out.trouble.includes(e.message)) out.trouble.push(e.message); } };
  const mine = await roadmapsOf(atlas, person.id);

  await step("tremplin", async () => {
    const levels = await levelsFrom(apps.tremplin);
    if (mine.some((m) => awaited(m.profile).length)) levels.push(...await approvedFrom(apps.tremplin));
    for (const { store } of mine) out.learned += (await takeLevels(store, person.id, levels, true, true)).raised;
  });
  await step("tremplin", async () => {
    for (const x of (await allUnsent(atlas, person.id, "tremplin")).slice(0, PER_ROUND)) {
      await apps.tremplin.call("memory_create_item", forTremplin(x));
      // Noted one by one: when the next one fails, this one is not sent again.
      await markSent(x.store, person.id, "tremplin", [x.skill.id]);
      out.sent.tremplin.push(x.skill.name);
    }
  });
  await step("resume", async () => {
    const all = await allUnsent(atlas, person.id, "resume"), words: Unsent[] = [];
    for (const x of all) {
      const review = passed(x.profile, x.skill.id);
      if (!review) { words.push(x); continue; }
      await sendProof(apps.resume, review.repo);
      await markSent(x.store, person.id, "resume", [x.skill.id]);
      out.sent.resume.push(x.skill.name);
    }
    if (!words.length) return;
    await apps.resume.call("import_text_evidence", { candidateId: await candidateOf(apps.resume), ...forResume(words) });
    for (const x of words) { await markSent(x.store, person.id, "resume", [x.skill.id]); out.sent.resume.push(x.skill.name); }
  });
  await step("resume", async () => {
    const due = (await roadmapsOf(atlas, person.id)).filter(({ profile }) => profile.synced.relay);
    if (!due.length) return;
    await apps.resume.call("sync_tremplin_learning", { candidateId: await candidateOf(apps.resume) });
    for (const { store } of due) await store.changeProfile(person.id, (p) => { delete p.synced.relay; });
  });
  // Only on the maps where the person asked for their applications once.
  if (offers) await step("resume", async () => {
    for (const { store, profile } of mine.filter(({ profile }) => profile.synced.resume)) {
      const seen = new Map(profile.offers.filter((o) => o.ref).map((o) => [o.ref!, o.stage])), gone = new Set(profile.dropped);
      const { added, updated } = await takeOffers(store, person.id, await offersFrom(apps.resume, undefined, (ref, stage) => gone.has(ref) || (seen.has(ref) && seen.get(ref) === stage)));
      out.offers += added + updated;
    }
  });
  return out;
}
export const told = (r: Round) => [r.learned ? `${r.learned} ${r.learned === 1 ? "station" : "stations"} filled in from Tremplin.` : "", ...(["tremplin", "resume"] as const).filter((a) => r.sent[a].length).map((a) => `${r.sent[a].join(", ")} sent to ${APP_NAMES[a]}.`), r.offers ? `${r.offers} ${r.offers === 1 ? "offer" : "offers"} updated.` : "", ...r.trouble].filter(Boolean).join(" ") || "Everything is in step.";
