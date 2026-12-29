// node scripts/check-link.ts <url> [<url> ...]   (or <url>@@<GitHub commits URL> to date a documentation page)   Opens each page and says whether the roadmap would accept it, and why.
import { readFileSync } from "node:fs";
import { refusal } from "../src/rules.ts";
import type { Expert } from "../src/schema.ts";
import { expertFor, look } from "../src/verify.ts";
const experts: Expert[] = JSON.parse(readFileSync(new URL("../data/experts.json", import.meta.url), "utf8"));
await Promise.all(process.argv.slice(2).map(async (arg) => {
  const [url, dateSource] = arg.split("@@"), e = await look(url, { dateSource }), why = refusal(e, experts);
  console.log(JSON.stringify({ asked: url, accepted: !why, ...(why ? { why } : {}), expert: expertFor(e, experts)?.id, ...e }));
}));
