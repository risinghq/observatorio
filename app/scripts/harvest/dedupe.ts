// Blocks the network's nodes into the groups a judge reads for entity
// resolution (docs/harvest.md). Pure: the API and the model live in
// scripts/dedupe.ts.

export type DedupeNode = {
  id: number;
  name: string;
  type: string;
  aliases: string[];
};

export type ParentOf = (type: string) => string | undefined;

const STOPWORDS = new Set([
  "de",
  "del",
  "la",
  "el",
  "los",
  "las",
  "en",
  "y",
  "a",
  "por",
  "para",
  "con",
  "e",
  "al",
  "un",
  "una",
  "su",
  "sus",
  "peru",
]);

const RARE_DF = 30;
const JACCARD = 0.5;
const DATE_GAP_DAYS = 7;
const MAX_GROUP = 25;

export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(s: string): Set<string> {
  return new Set(
    normalize(s)
      .split(" ")
      .filter((t) => t.length >= 3 && !STOPWORDS.has(t) && !/\d/.test(t)),
  );
}

// "Entidad (Sigla)" splits into the normalized name without its trailing
// parenthetical and the normalized acronym inside it.
function stripParen(raw: string): { base: string; acronym: string | null } {
  const m = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(raw);
  if (!m) return { base: normalize(raw), acronym: null };
  return {
    base: normalize(m[1]!),
    acronym: normalize(m[2]!) || null,
  };
}

const MONTHS = new Map(
  [
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "setiembre",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
  ].map((m, i) => [m, i + 1]),
);

// A day [d, d], a month [first, last], or null when the name has no usable
// date. A bare year is not a date: it cannot put two events a week apart.
export function dateRange(name: string): [number, number] | null {
  const day = Date.UTC(0, 0, 1);
  const full = /(\d{4})-(\d{2})-(\d{2})/.exec(name);
  if (full) {
    const t = Date.UTC(+full[1]!, +full[2]! - 1, +full[3]!);
    return isNaN(t) ? null : [t - day, t - day];
  }
  const month = /(\d{4})-(\d{2})(?!-\d)/.exec(name);
  if (month) {
    const [y, m] = [+month[1]!, +month[2]!];
    if (m < 1 || m > 12) return null;
    return [Date.UTC(y, m - 1, 1) - day, Date.UTC(y, m, 0) - day];
  }
  const spanish = new RegExp(
    `\\b(${[...MONTHS.keys()].join("|")})\\s+de\\s+(\\d{4})|\\b(${[...MONTHS.keys()].join("|")})\\s+(\\d{4})`,
  ).exec(normalize(name));
  if (spanish) {
    const m = MONTHS.get(spanish[1] ?? spanish[3]!)!;
    const y = +(spanish[2] ?? spanish[4]!);
    return [Date.UTC(y, m - 1, 1) - day, Date.UTC(y, m, 0) - day];
  }
  return null;
}

function isEventFamily(type: string, parentOf: ParentOf): boolean {
  return type === "event" || parentOf(type) === "event";
}

// The types a cluster may mix: equal types always, and inside the event
// family the generic "event" merges with a specific kind. Two specific kinds
// (homicidio, extorsion) never mix.
export function typesCompatible(
  a: string,
  b: string,
  parentOf: ParentOf,
): boolean {
  if (a === b) return true;
  if (!isEventFamily(a, parentOf) || !isEventFamily(b, parentOf)) return false;
  return a === "event" || b === "event";
}

type Blocked = {
  node: DedupeNode;
  names: { base: string; acronym: string | null }[];
  tokens: Set<string>;
  range: [number, number] | null;
  years: Set<string>;
};

function jaccard(a: Set<string>, b: Set<string>): number {
  let common = 0;
  for (const t of a) if (b.has(t)) common++;
  return common / (a.size + b.size - common);
}

function subsetWithRare(
  a: Set<string>,
  b: Set<string>,
  rare: Set<string>,
): boolean {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let sharedRare = false;
  for (const t of small) {
    if (!big.has(t)) return false;
    if (rare.has(t)) sharedRare = true;
  }
  return small.size > 0 && sharedRare;
}

function nonEventPair(a: Blocked, b: Blocked, rare: Set<string>): boolean {
  for (const x of a.names) {
    for (const y of b.names) {
      if (x.base === y.base) return true;
      if (x.acronym && (x.acronym === y.base || x.acronym === y.acronym))
        return true;
      if (y.acronym && y.acronym === x.base) return true;
    }
  }
  if (
    a.tokens.size > 0 &&
    b.tokens.size > 0 &&
    jaccard(a.tokens, b.tokens) >= JACCARD
  )
    return true;
  return subsetWithRare(a.tokens, b.tokens, rare);
}

function sharesRare(
  a: Set<string>,
  b: Set<string>,
  rare: Set<string>,
): boolean {
  for (const t of a) if (rare.has(t) && b.has(t)) return true;
  return false;
}

function disjoint(a: Set<string>, b: Set<string>): boolean {
  for (const x of a) if (b.has(x)) return false;
  return true;
}

// Two dated events pair within a week on one shared rare token. Two events
// with no day or month ("Secuestro de Jenss Lara en Trujillo, 2026") pair on
// their words unless the names give different years. A dated and an undated
// event never pair: one bridge would join a week's chain of dated events to
// every undated one, and the 25-node chunks would mix unrelated names.
function eventPair(a: Blocked, b: Blocked, rare: Set<string>): boolean {
  if (a.range !== null && b.range !== null) {
    const gap =
      Math.max(a.range[0], b.range[0]) - Math.min(a.range[1], b.range[1]);
    if (gap > DATE_GAP_DAYS * 86_400_000) return false;
    return sharesRare(a.tokens, b.tokens, rare);
  }
  if (a.range !== null || b.range !== null) return false;
  if (a.years.size > 0 && b.years.size > 0 && disjoint(a.years, b.years))
    return false;
  return (
    jaccard(a.tokens, b.tokens) >= JACCARD &&
    sharesRare(a.tokens, b.tokens, rare)
  );
}

/**
 * Groups of node ids (2 to 25 each) that may name one entity. Event-family
 * nodes block together; every other type blocks only with itself. Pairs in
 * `distinct` ("a:b", a < b) are already judged different and never block.
 */
export function candidateGroups(
  nodes: DedupeNode[],
  distinct: Set<string>,
  parentOf: ParentOf,
): number[][] {
  const buckets = new Map<string, DedupeNode[]>();
  for (const n of nodes) {
    const key = isEventFamily(n.type, parentOf) ? "~event" : n.type;
    const list = buckets.get(key);
    if (list) list.push(n);
    else buckets.set(key, [n]);
  }

  const pairs = new Set<string>();
  for (const [key, bucket] of buckets) {
    const df = new Map<string, number>();
    const prepared = bucket.map((node) => {
      const forms = [node.name, ...node.aliases];
      const names = forms.map(stripParen);
      const toks = new Set<string>();
      for (const f of forms) for (const t of tokens(f)) toks.add(t);
      for (const t of toks) df.set(t, (df.get(t) ?? 0) + 1);
      return {
        node,
        names,
        tokens: toks,
        range: key === "~event" ? dateRange(node.name) : null,
        years: new Set(node.name.match(/\b(?:19|20)\d{2}\b/g) ?? []),
      } satisfies Blocked;
    });
    const rare = new Set(
      [...df.entries()].filter(([, n]) => n <= RARE_DF).map(([t]) => t),
    );
    const event = key === "~event";
    for (let i = 0; i < prepared.length; i++) {
      for (let j = i + 1; j < prepared.length; j++) {
        const a = prepared[i]!;
        const b = prepared[j]!;
        if (
          event
            ? !typesCompatible(a.node.type, b.node.type, parentOf) ||
              !eventPair(a, b, rare)
            : !nonEventPair(a, b, rare)
        )
          continue;
        const [lo, hi] =
          a.node.id < b.node.id
            ? [a.node.id, b.node.id]
            : [b.node.id, a.node.id];
        if (!distinct.has(`${lo}:${hi}`)) pairs.add(`${lo}:${hi}`);
      }
    }
  }

  const adjacent = new Map<number, number[]>();
  for (const p of pairs) {
    const [a, b] = p.split(":").map(Number) as [number, number];
    (adjacent.get(a) ?? adjacent.set(a, []).get(a)!).push(b);
    (adjacent.get(b) ?? adjacent.set(b, []).get(b)!).push(a);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const order = (id: number) => {
    const n = byId.get(id)!;
    const date = String(dateRange(n.name)?.[0] ?? 0).padStart(15, "0");
    return `${date}\0${normalize(n.name)}\0${id}`;
  };
  const groups: number[][] = [];
  const seen = new Set<number>();
  for (const start of adjacent.keys()) {
    if (seen.has(start)) continue;
    const component: number[] = [];
    const queue = [start];
    seen.add(start);
    while (queue.length) {
      const id = queue.pop()!;
      component.push(id);
      for (const next of adjacent.get(id)!) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    component.sort((x, y) => order(x).localeCompare(order(y)));
    for (let i = 0; i < component.length; i += MAX_GROUP) {
      groups.push(component.slice(i, i + MAX_GROUP));
    }
  }
  return groups.filter((g) => g.length >= 2);
}
