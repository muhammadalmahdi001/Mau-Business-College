// A31 SRCH023 — pure rules: typo tolerance + autocomplete over a vocabulary. No prisma here.
export function normalise(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Levenshtein distance with an early exit once it exceeds `max`. */
export function editDistance(a: string, b: string, max = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** How many typos we allow for a word of this length. */
export function allowedTypos(len: number): number {
  if (len <= 3) return 0;
  if (len <= 6) return 1;
  return 2;
}

/** Corrects each word of the query against the vocabulary; returns null when nothing needed fixing or nothing close exists. */
export function didYouMean(query: string, vocabulary: string[]): string | null {
  const words = normalise(query).split(" ").filter(Boolean);
  if (!words.length) return null;
  const vocab = new Set(
    vocabulary.flatMap((v) => normalise(v).split(" ")).filter((w) => w.length > 1),
  );
  let changed = false;
  const out = words.map((w) => {
    if (vocab.has(w)) return w;
    const max = allowedTypos(w.length);
    if (max === 0) return w;
    let best: string | null = null,
      bestD = max + 1;
    for (const v of vocab) {
      const d = editDistance(w, v, max);
      if (d < bestD || (d === bestD && best !== null && v < best)) {
        best = v;
        bestD = d;
      }
    }
    if (best && bestD <= max) {
      changed = true;
      return best;
    }
    return w;
  });
  return changed ? out.join(" ") : null;
}

export type Suggestion = { text: string; kind: string };

/** Prefix matches first, then word-prefix matches, then substring; stable, capped, de-duplicated. */
export function autocomplete(prefix: string, candidates: Suggestion[], limit = 8): Suggestion[] {
  const p = normalise(prefix);
  if (p.length < 2) return [];
  const seen = new Set<string>();
  const scored: { s: Suggestion; rank: number }[] = [];
  for (const c of candidates) {
    const n = normalise(c.text);
    if (seen.has(n)) continue;
    let rank = -1;
    if (n.startsWith(p)) rank = 0;
    else if (n.split(" ").some((w) => w.startsWith(p))) rank = 1;
    else if (n.includes(p)) rank = 2;
    if (rank >= 0) {
      seen.add(n);
      scored.push({ s: c, rank });
    }
  }
  scored.sort(
    (x, y) =>
      x.rank - y.rank || x.s.text.length - y.s.text.length || x.s.text.localeCompare(y.s.text),
  );
  return scored.slice(0, Math.max(1, Math.min(limit, 20))).map((x) => x.s);
}

/** What we store about a query: never the raw text of very short or email-like input. */
export function queryLogEntry(
  q: string,
  resultCount: number,
): { term: string; resultCount: number } | null {
  const term = normalise(q).slice(0, 80);
  if (term.length < 2) return null;
  if (/@/.test(q)) return null;
  return { term, resultCount: Math.max(0, Math.floor(resultCount)) };
}

export function summariseQueries(rows: { term: string; resultCount: number }[], top = 10) {
  const m = new Map<string, { term: string; searches: number; zero: number }>();
  for (const r of rows) {
    const e = m.get(r.term) ?? { term: r.term, searches: 0, zero: 0 };
    e.searches++;
    if (r.resultCount === 0) e.zero++;
    m.set(r.term, e);
  }
  const all = [...m.values()];
  return {
    total: rows.length,
    topTerms: [...all]
      .sort((a, b) => b.searches - a.searches || a.term.localeCompare(b.term))
      .slice(0, top),
    zeroResultTerms: all
      .filter((e) => e.zero > 0)
      .sort((a, b) => b.zero - a.zero || a.term.localeCompare(b.term))
      .slice(0, top),
  };
}
