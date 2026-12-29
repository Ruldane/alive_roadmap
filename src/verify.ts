// Opens a page and reports what is really on it. Nothing here trusts what the caller says about a link.
import { hasHost, type Expert } from "./schema.ts";

export type Evidence = {
  url: string; status: number; title?: string; author?: string; published?: string; updated?: string; dateFrom?: string;
  channel?: string; handle?: string; views?: number; minutes?: number; problem?: string;
  /** Articles only: false when the page is clearly in another language, and how long the text is. */
  english?: boolean; words?: number;
  /** What the page says, for checks only. It is never saved. */
  text?: string;
};

const day = (v: string | undefined) => {
  if (!v) return undefined;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) || /T|Z|GMT|\+/.test(v) ? v : `${v} UTC`);
  const iso = Number.isNaN(+d) ? undefined : d.toISOString().slice(0, 10);
  return iso && iso >= "1995" && +d <= Date.now() + 86_400_000 ? iso : undefined;
};
const decode = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&quot;/g, '"').replace(/&apos;|&rsquo;/g, "'").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

function meta(html: string, ...names: string[]) {
  for (const name of names) for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    if (!new RegExp(`(?:name|property|itemprop)\\s*=\\s*["']?${name.replace(/[.:]/g, "\\$&")}["'\\s>]`, "i").test(tag)) continue;
    const value = tag.match(/content\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/content\s*=\s*'([^']*)'/i)?.[1];
    if (value?.trim()) return decode(value);
  }
}

const MONTH = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
const DATE = `(${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+20\\d\\d|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}\\s+20\\d\\d|20\\d\\d[-/]\\d{2}[-/]\\d{2})`;
const readable = (s: string | undefined) => day(s?.replace(/(\d)(st|nd|rd|th)\b/, "$1").replace(/\./g, "").replace(/\//g, "-"));

export function readHtml(html: string): Omit<Evidence, "url" | "status"> {
  const ld = (html.match(/<script[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) ?? []).join("\n");
  const fromLd = (key: string) => ld.match(new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`))?.[1];
  const title = meta(html, "og:title", "twitter:title") ?? decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const ldAuthor = ld.match(/"author"\s*:\s*\[?\s*\{[^}]*?"name"\s*:\s*"([^"]+)"/)?.[1];
  const author = meta(html, "author", "article:author", "citation_author", "parsely-author") ?? (ldAuthor ? decode(ldAuthor) : undefined);
  const text = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const updatedText = text.match(new RegExp(`(?:last (?:updated|modified|reviewed|edited)|updated|modified)(?: on| at)?:?\\s*${DATE}`, "i"))?.[1];
  const publishedText = text.match(new RegExp(`(?:published|posted|date)(?: on| at)?:?\\s*${DATE}`, "i"))?.[1];
  const time = html.match(/<time\b[^>]*datetime\s*=\s*["']?([^"'\s>]+)/i)?.[1];
  const early = text.slice(0, 6000).match(new RegExp(DATE, "i"))?.[1];
  const pick = (...c: [string, string | undefined][]) => { for (const [from, v] of c) if (v) return { v, from }; };
  const published = pick(["structured data", day(fromLd("datePublished"))], ["structured data", day(fromLd("uploadDate"))], ["page metadata", day(meta(html, "article:published_time", "datePublished", "citation_publication_date", "date", "publish-date", "dc.date"))], ["date printed on the page", readable(publishedText)], ["date printed on the page", day(time)], ["date printed on the page", readable(early)]);
  const updated = pick(["structured data", day(fromLd("dateModified"))], ["page metadata", day(meta(html, "article:modified_time", "og:updated_time", "dateModified", "last-modified", "docsearch:modified"))], ["date printed on the page", readable(updatedText)]);
  // The <article> of a page is sometimes only a card for another article: then <main> holds the text.
  const [article, main] = [/<article\b[\s\S]*<\/article>/i, /<main\b[\s\S]*<\/main>/i].map((tag) => html.match(tag)?.[0].replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "));
  const body = (article && !(article.split(/\s+/).length < 250 && main && main.length > 3 * article.length) ? article : main) ?? text;
  const all = body.toLowerCase().match(/[\p{L}']+/gu) ?? [], small = all.filter((w) => /^(the|and|of|to|is|that|for|with|this|it)$/.test(w)).length;
  // Some English sites declare another language: the words of the text decide when there are enough of them.
  const english = all.length > 120 ? small / all.length > 0.08 : !/<html[^>]*\blang\s*=\s*["']?(?!en)[a-z]{2}\b/i.test(html);
  return { english, words: all.length, text: decode(text), title: title || undefined, author: author && !/^https?:/.test(author) ? author : undefined, published: published?.v, updated: updated?.v && updated.v >= (published?.v ?? "") ? updated.v : undefined, dateFrom: published?.from ?? updated?.from };
}

function readYouTube(html: string): Omit<Evidence, "url" | "status"> {
  const get = (re: RegExp) => html.match(re)?.[1];
  const str = (v: string | undefined) => { try { return v === undefined ? undefined : (JSON.parse(`"${v}"`) as string); } catch { return v; } };
  const views = Number(get(/"viewCount":"(\d+)"/)), seconds = Number(get(/"lengthSeconds":"(\d+)"/));
  const playable = get(/"playabilityStatus":\{"status":"(\w+)"/);
  return {
    title: meta(html, "og:title", "title"), published: day(get(/"publishDate":"([^"]+)"/) ?? get(/"uploadDate":"([^"]+)"/)), dateFrom: "YouTube",
    channel: str(get(/"ownerChannelName":"((?:[^"\\]|\\.)*)"/)), author: str(get(/"ownerChannelName":"((?:[^"\\]|\\.)*)"/)),
    handle: get(/"ownerProfileUrl":"https?:\/\/www\.youtube\.com\/@?([^"]+)"/), views: views || undefined, minutes: seconds ? Math.max(1, Math.round(seconds / 60)) : undefined,
    text: str(get(/"shortDescription":"((?:[^"\\]|\\.)*)"/)),
    problem: playable && playable !== "OK" ? "The video cannot be played." : undefined,
  };
}

/** Documentation often shows no date. Its public GitHub history does. */
async function lastCommit(history: string): Promise<string | undefined> {
  try {
    const res = await fetch(`${history}.atom`, { signal: AbortSignal.timeout(20_000) });
    return res.ok ? day((await res.text()).match(/<entry>[\s\S]*?<updated>([^<]+)</)?.[1]) : undefined;
  } catch { return undefined; }
}

// One site at a time per turn, with a pause: asking too fast makes a site refuse everybody on this network.
export const YOUTUBE = /(^|\.)(youtube\.com|youtu\.be)$/;
const REFUSED = "This site refuses automatic checks. Open the page in a browser to check it.";
const turns = new Map<string, Promise<unknown>>(), restUntil = new Map<string, number>();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function inTurn<T>(host: string, run: () => Promise<T>): Promise<T> {
  const mine = (turns.get(host) ?? Promise.resolve()).then(run, run);
  turns.set(host, mine.then(() => wait(YOUTUBE.test(host) ? 2500 : 150), () => wait(150)));
  return mine;
}
const PLAYLIST = /youtube\.com\/playlist\?/;

export function look(url: string, opts: { dateSource?: string; signal?: AbortSignal } = {}): Promise<Evidence> {
  const host = new URL(url).hostname;
  return inTurn(host, async () => {
    // After a "too many requests" the site is left alone for ten minutes.
    if (opts.signal?.aborted) throw opts.signal.reason;
    if ((restUntil.get(host) ?? 0) > Date.now()) return { url, status: 429, problem: REFUSED };
    const found = await open(url, opts);
    if (found.status === 429) restUntil.set(host, Date.now() + 600_000);
    return found;
  });
}
async function open(url: string, opts: { dateSource?: string; signal?: AbortSignal }): Promise<Evidence> {
  const { signal, dateSource } = opts, timeout = AbortSignal.timeout(25_000);
  try {
    const res = await fetch(url, { redirect: "follow", headers: { "accept-language": "en-US,en;q=0.9", accept: "text/html,application/xhtml+xml" }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    const html = (await res.text()).slice(0, 6_000_000), base = { url: res.url, status: res.status };
    if (/<title>\s*(Just a moment|Attention Required|Access denied)/i.test(html) || [401, 403, 429, 503].includes(res.status)) return { ...base, url, problem: REFUSED };
    if (!res.ok) return { ...base, problem: `The page answers with error ${res.status}.` };
    if (YOUTUBE.test(new URL(res.url).hostname) && !PLAYLIST.test(res.url)) {
      const found = readYouTube(html);
      return found.title && found.published ? { ...base, ...found } : { ...base, ...found, problem: found.problem ?? "This video does not exist or is private." };
    }
    const found = readHtml(html);
    if (/\b(404|page not found|not found)\b/i.test(found.title ?? "")) return { ...base, ...found, problem: "The page says it was not found." };
    if (dateSource) {
      const commit = await lastCommit(dateSource);
      if (commit) return { ...base, ...found, updated: commit, dateFrom: "GitHub history of the page" };
    }
    return { ...base, ...found };
  } catch (e) {
    if (signal?.aborted) throw e;
    return { url, status: 0, problem: `The page could not be opened (${(e as Error).name === "TimeoutError" ? "too slow" : "no connection"}).` };
  }
}

/** Who on the list this page belongs to. */
export function expertFor(e: Pick<Evidence, "url" | "handle">, experts: Expert[]): Expert | undefined {
  const url = new URL(e.url);
  if (/(^|\.)youtube\.com$/.test(url.hostname)) return e.handle ? experts.find((x) => x.youtube.some((h) => h.toLowerCase() === e.handle!.toLowerCase())) : undefined;
  return experts.filter((x) => x.sites.some((s) => hasHost(url, s))).sort((a, b) => Math.max(...b.sites.map((s) => s.length)) - Math.max(...a.sites.map((s) => s.length)))[0];
}
