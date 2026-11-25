export type DomainTerms = {
  domain: string;
  keywords: string[];
  exclude: string[];
};

/** Lowercase and without accents, as the catalog writes its terms. */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// A term matches at the start of a word, so "extorsi" finds "extorsión" and
// "extorsionadores" but "gol" does not find "angola".
function hits(text: string, terms: string[]): number {
  return terms.filter((t) => new RegExp(`(^|[^a-z0-9])${escape(t)}`).test(text))
    .length;
}

/**
 * The domain whose keywords the item names most, or null. Two distinct
 * exclude terms rule the item out of that domain: one alone is often a
 * passing word in a crime story.
 */
export function pickDomain(
  title: string,
  description: string,
  domains: DomainTerms[],
): string | null {
  const text = fold(`${title} ${description}`);
  let best: { domain: string; score: number } | null = null;
  for (const d of domains) {
    if (hits(text, d.exclude) >= 2) continue;
    const score = hits(text, d.keywords);
    if (score > 0 && (!best || score > best.score)) {
      best = { domain: d.domain, score };
    }
  }
  return best?.domain ?? null;
}
