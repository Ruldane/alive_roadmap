// The weekly update of the general maps: read the job boards, keep the count, open every link, look for new skills.
import { Claude, ModelError, type Model } from "./claude.ts";
import { scout } from "./coach.ts";
import { readAllBoards } from "./jobs.ts";
import { sorter } from "./maps.ts";
import { days } from "./market.ts";
import { today } from "./rules.ts";
import { Atlas, RoadmapError, type Store } from "./store.ts";

export const EVERY_DAYS = 7, RETRY_HOURS = 6;
export function nextUpdate(store: Store): string {
  const { collected } = store.postings();
  return collected ? new Date(Date.parse(collected) + EVERY_DAYS * 86_400_000).toISOString().slice(0, 10) : today();
}
/** `now` is a time in milliseconds. A failed try waits a few hours, so a lost connection does not mean a try every hour. */
export function isDue(store: Store, now = Date.now()): boolean {
  const { weekly, tried } = store.settings(), { collected } = store.postings();
  if (!weekly || (tried && now - Date.parse(tried) < RETRY_HOURS * 3_600_000)) return false;
  return !collected || days(collected, new Date(now).toISOString().slice(0, 10)) >= EVERY_DAYS;
}
export type Updated = { map: string; count: number; checked: number; unreachable: number; broken: { url: string; problem: string }[]; found: number; scoutProblem?: string };
export type Step = (name: string, done: number, total: number) => void;
/** Updates several maps with one reading of the boards. `model` is null when there is no key: then no new skill is looked for. */
export async function update(stores: Store[], model: Model | null, { readBoards = readAllBoards, onStep = (() => {}) as Step } = {}): Promise<Updated[]> {
  const claimed: Store[] = [], out: Updated[] = [];
  try {
    for (const s of stores) { s.claimUpdate(); claimed.push(s); }
    const boards = await readBoards(stores.map((s) => sorter(s.info())), (d, t) => onStep("Reading job boards", d, t));
    // Every count first: it is the one thing that cannot be done again later.
    const counts = stores.map((s, i) => s.savePostings(boards.maps[i], { boards: boards.boards, failed: boards.failed }));
    for (const [i, store] of stores.entries()) {
      const links = await store.recheck(undefined, (d, t) => onStep("Opening every link", d, t));
      let found = 0, scoutProblem: string | undefined;
      if (model && store.settings().scout) {
        onStep("Looking for new skills", 0, 1);
        // The count and the links are saved already: a problem here must not hide them.
        try { found = (await scout(model, store)).length; } catch (e) { scoutProblem = e instanceof ModelError || e instanceof RoadmapError ? e.message : "The search for new skills stopped before the end."; }
      }
      out.push({ map: store.info().id, count: counts[i], ...links, found, ...(scoutProblem ? { scoutProblem } : {}) });
    }
    return out;
  } finally { for (const s of claimed) s.endUpdate(); }
}

if (import.meta.main) {
  const key = process.env.ANTHROPIC_API_KEY?.trim() || undefined, always = !process.argv.includes("--if-due");
  const stores = new Atlas().all().filter((s) => always || isDue(s));
  if (!stores.length) console.log("Nothing to do yet: every map was updated less than a week ago.");
  else {
    let last = "";
    for (const r of await update(stores, key ? new Claude(key, Number(process.env.MAX_SPEND_USD) || 3) : null, { onStep: (name) => { if (name !== last) console.log(`${(last = name)}...`); } }))
      console.log(`${r.map}: ${r.count} postings read, ${r.checked} links opened, ${r.broken.length} with a problem, ${r.found} new skills proposed.${r.scoutProblem ? ` New skills: ${r.scoutProblem}` : ""}`);
  }
}
