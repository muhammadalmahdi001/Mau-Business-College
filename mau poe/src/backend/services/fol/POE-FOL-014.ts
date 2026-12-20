import { defineService } from "../../core/service";
export default defineService<
  { texts: string[]; glossary: Record<string, string>; ignore?: string[] },
  {
    used: Array<{ abbreviation: string; meaning: string; count: number }>;
    undefinedAbbreviations: Array<{ abbreviation: string; count: number }>;
    unusedGlossary: string[];
  }
>(
  { code: "POE-FOL-014", name: "Support a list of abbreviations where useful", roles: "any" },
  ({ texts, glossary, ignore = ["PDF", "PNG", "ID", "OK", "AM", "PM"] }) => {
    const cnt = new Map<string, number>();
    for (const t of texts)
      for (const m of t.matchAll(/\b[A-Z][A-Z0-9]{1,7}\b/g))
        cnt.set(m[0], (cnt.get(m[0]) ?? 0) + 1);
    const used: Array<{ abbreviation: string; meaning: string; count: number }> = [];
    const und: Array<{ abbreviation: string; count: number }> = [];
    for (const [a, n] of [...cnt].sort(([x], [y]) => x.localeCompare(y))) {
      if (ignore.includes(a)) continue;
      glossary[a]
        ? used.push({ abbreviation: a, meaning: glossary[a], count: n })
        : und.push({ abbreviation: a, count: n });
    }
    return {
      used,
      undefinedAbbreviations: und,
      unusedGlossary: Object.keys(glossary)
        .filter((k) => !cnt.has(k))
        .sort(),
    };
  },
);
