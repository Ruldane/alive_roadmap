// A skill lists plain terms, not regular expressions, so nobody (person or AI) can write a pattern that hangs the app.
// "terraform" matches any case. "=RAG" is case sensitive. "evaluat*" matches any ending. Spaces also match hyphens.
const wordish = (c: string | undefined) => c !== undefined && /[A-Za-z0-9]/.test(c);
const flat = (s: string) => s.replace(/[\s-]+/g, " ");
export type Prepared = { exact: string; lower: string };
export const prepare = (text: string): Prepared => { const exact = flat(text); return { exact, lower: exact.toLowerCase() }; };

export function hasTerm(text: Prepared, term: string): boolean {
  const cased = term.startsWith("="), open = term.endsWith("*");
  const core = flat(term.slice(cased ? 1 : 0, open ? -1 : undefined).trim());
  if (!core) return false;
  const hay = cased ? text.exact : text.lower, needle = cased ? core : core.toLowerCase();
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) {
    const before = i === 0 || !wordish(hay[i - 1]) || !wordish(needle[0]);
    const after = open || !wordish(hay[i + needle.length]) || !wordish(needle.at(-1));
    if (before && after) return true;
  }
  return false;
}
export const matches = (text: Prepared, terms: string[]) => terms.some((t) => hasTerm(text, t));
