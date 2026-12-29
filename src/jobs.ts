// Reads public job boards. No key, no account: these are the feeds companies publish for their own careers pages.
/** A job of a map. AI jobs are listed in schema.ts, those of other fields in their map.json. */
export type RoleId = string;
/** Which jobs a posting belongs to. None: it is not for this map. */
export type Sort = (title: string, text: string) => RoleId[];
export type Posting = { id: string; company: string; title: string; url: string; posted: string; roles: RoleId[]; text: string };

export const BOARDS: Record<"greenhouse" | "ashby" | "lever", string[]> = {
  greenhouse: ["anthropic", "databricks", "waymo", "scaleai", "intercom", "cloudflare", "reddit", "stripe", "gleanwork", "togetherai", "pinterest", "coreweave", "samsara", "mongodb", "dropbox", "airbnb", "figma", "instacart", "gitlab", "nuro", "elastic", "twilio", "datadog", "lyft", "robinhood", "assemblyai", "arizeai", "snorkelai", "asana", "duolingo", "okta", "brex", "labelbox", "discord"],
  ashby: ["openai", "sierra", "snowflake", "cohere", "baseten", "mercor", "perplexity", "distyl", "decagon", "cognition", "writer", "harvey", "modal", "notion", "crusoe", "deepgram", "langchain", "lovable", "ramp", "abridge", "suno", "elevenlabs", "temporal", "legora", "supabase", "sentry", "lambda", "n8n", "replit", "elicit", "dust", "braintrust", "anyscale", "livekit", "ambiencehealthcare", "linear", "posthog", "vapi", "unstructured", "llamaindex", "synthesia", "pinecone"],
  lever: ["palantir", "veeva", "zoox"],
};

const AI = /\b(AI|A\.I\.|ML|LLMs?|GenAI|generative|machine learning|deep learning|agents?|agentic|model|inference|applied)\b/i;
const NOT_TECH = /\b(recruit\w*|sourcer|counsel|legal|attorney|account (executive|manager|director)|sales (?!engineer)|marketing|finance|accountant|payroll|executive assistant|administrative|people partner|HR|communications|designer|writer|tutor|annotator|trainer|copywriter|policy|economist|buyer|procurement|facilities|technician|electrician|construction|mechanical|hardware|ASIC|RTL|silicon|optical|driver|operator|SDR|BDR|partnerships?|customer success)\b/i;
const ENGINEERISH = /\b(engineer\w*|developer|scientist|architect|researcher|member of technical staff|MTS|programmer)\b/i;

/** Which jobs a title belongs to. A posting can count for two. Empty means it is not an AI job we track. */
export function rolesFor(title: string): RoleId[] {
  const t = title.replace(/[–—]/g, "-"), out = new Set<RoleId>();
  if (NOT_TECH.test(t)) return [];
  if (/\bproduct manager\b|\bproduct lead\b/i.test(t)) return AI.test(t) ? ["ai-product-manager"] : [];
  if (/\bforward[- ]deployed\b|\bdeployment engineer\b|\bdeployed engineer\b/i.test(t)) out.add("forward-deployed-engineer");
  if (/\b(solutions?|customer|sales|pre-?sales|partner)\b.*\b(architect|engineer)/i.test(t) && (AI.test(t) || /solutions? (architect|engineer)/i.test(t))) out.add("ai-solutions-architect");
  if (/\bAI architect\b/i.test(t)) out.add("ai-solutions-architect");
  if (!ENGINEERISH.test(t)) return [...out];
  if (/\b(red team\w*|AI security|safeguards?|trust (and|&) safety|abuse|adversarial|AI safety)\b/i.test(t) || (/\bsecurity\b/i.test(t) && AI.test(t))) out.add("ai-security-engineer");
  if (/\b(ML|AI|machine learning|model|GPU|training|inference)\b.*\b(infra\w*|platform|systems|serving|performance|compute|kernels?)\b/i.test(t) || /\b(infra\w*|platform|systems|performance)\b.*\b(ML|AI|machine learning|inference|GPU|training)\b/i.test(t) || /\binference\b|\bMLOps\b/i.test(t)) out.add("ai-infrastructure-engineer");
  if (/\bresearch (engineer|scientist)\b|\bresearcher\b|\bapplied (research|scientist)\b/i.test(t)) out.add("research-engineer");
  if (/\b(data engineer|analytics engineer|data platform|data infrastructure)\b/i.test(t)) out.add("data-engineer");
  if (/\b(machine learning|ML|deep learning)\b/i.test(t) && /\bengineer|scientist\b/i.test(t) && !out.has("ai-infrastructure-engineer")) out.add("ml-engineer");
  if (/\b(AI|LLM|agents?|agentic|GenAI|generative AI|applied AI)\b/i.test(t) && /\b(product engineer|full[- ]?stack|front[- ]?end|product)\b/i.test(t) || /\bproduct engineer\b/i.test(t)) out.add("ai-product-engineer");
  if (/\b(AI|LLM|agents?|agentic|GenAI|generative AI|applied AI)\b/i.test(t) && !["forward-deployed-engineer", "ai-solutions-architect", "ai-infrastructure-engineer", "ai-security-engineer", "research-engineer"].some((r) => out.has(r))) out.add("ai-engineer");
  return [...out];
}

/** Titles like "Data Engineer" are only AI jobs when the text says so. */
const isAiJob = (text: string) => (text.match(/\b(AI|LLMs?|ML|machine learning|agents?|agentic)\b/g) ?? []).length >= 2;
export const sortAI: Sort = (title, text) => { const roles = rolesFor(title); return roles.length && isAiJob(text) ? roles : []; };

const NAMES: Record<string, string> = { openai: "OpenAI", langchain: "LangChain", elevenlabs: "ElevenLabs", posthog: "PostHog", livekit: "LiveKit", llamaindex: "LlamaIndex", ambiencehealthcare: "Ambience Healthcare", n8n: "n8n", supabase: "Supabase" };
export const properName = (c: string) => NAMES[c.toLowerCase()] ?? (c === c.toLowerCase() ? c[0].toUpperCase() + c.slice(1) : c);
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", "#39": "'" };
export const plain = (html: string) => html
  .replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, e) => ENTITIES[e]).replace(/<[^>]+>/g, " ").replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, e) => ENTITIES[e]).replace(/\s+/g, " ").trim();

async function json(url: string, signal?: AbortSignal): Promise<any> {
  const timeout = AbortSignal.timeout(60_000);
  const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
const day = (v: unknown) => { const d = new Date(v as string); return Number.isNaN(+d) ? "" : d.toISOString().slice(0, 10); };

/** One list per map: a board is read once, whatever the number of maps. */
export async function readBoard(kind: keyof typeof BOARDS, board: string, sorts: Sort[] = [sortAI], signal?: AbortSignal): Promise<Posting[][]> {
  const rows: Omit<Posting, "roles">[] = [];
  if (kind === "greenhouse") {
    const d = await json(`https://boards-api.greenhouse.io/v1/boards/${board}/jobs?content=true`, signal);
    for (const j of d.jobs) rows.push({ id: `gh-${j.id}`, company: j.company_name || board, title: j.title, url: j.absolute_url, posted: day(j.first_published ?? j.updated_at), text: j.content ?? "" });
  } else if (kind === "ashby") {
    const d = await json(`https://api.ashbyhq.com/posting-api/job-board/${board}`, signal);
    for (const j of d.jobs) if (j.isListed !== false) rows.push({ id: `ash-${j.id}`, company: board, title: j.title, url: j.jobUrl, posted: day(j.publishedAt), text: j.descriptionPlain ?? j.descriptionHtml ?? "" });
  } else {
    const d = await json(`https://api.lever.co/v0/postings/${board}?mode=json`, signal);
    for (const j of d) rows.push({ id: `lev-${j.id}`, company: board, title: j.text, url: j.hostedUrl, posted: day(j.createdAt), text: [j.descriptionPlain, ...(j.lists ?? []).map((l: any) => `${l.text} ${l.content}`), j.additionalPlain].join(" ") });
  }
  // The same job is often posted once per city: keep one.
  const plainText = new Map<string, string>(), textOf = (r: { id: string; text: string }) => plainText.get(r.id) ?? (plainText.set(r.id, plain(r.text)), plainText.get(r.id)!);
  return sorts.map((sort) => {
    const seen = new Set<string>(), out: Posting[] = [];
    for (const r of rows) {
      // The title alone rules most postings out: only the others are cleaned and read.
      if (!sort(r.title, "AI AI").length) continue;
      const text = textOf(r), roles = sort(r.title, text), key = r.title.replace(/\s*[-–—(,|].*$/, "").toLowerCase().trim() + "|" + text.slice(0, 400);
      if (!roles.length || seen.has(key)) continue;
      seen.add(key);
      out.push({ ...r, title: r.title.trim(), company: properName(r.company), roles, text });
    }
    return out;
  });
}

export type Boards = { maps: Posting[][]; failed: string[]; boards: number };
export async function readAllBoards(sorts: Sort[] = [sortAI], onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<Boards> {
  const todo = Object.entries(BOARDS).flatMap(([k, list]) => list.map((b) => [k as keyof typeof BOARDS, b] as const));
  const maps: Posting[][] = sorts.map(() => []), failed: string[] = [];
  let done = 0, next = 0;
  await Promise.all(Array.from({ length: 10 }, async () => {
    while (next < todo.length) {
      const [kind, board] = todo[next++];
      try { (await readBoard(kind, board, sorts, signal)).forEach((list, i) => maps[i].push(...list)); } catch (e) { if (signal?.aborted) throw e; failed.push(board); }
      onProgress?.(++done, todo.length);
    }
  }));
  return { maps, failed, boards: todo.length };
}
