// A30 SUP022 — pure rules for the support knowledge base: validation and ranked search.
export const KB_CATEGORIES = ["general", "technical", "academic", "finance", "exams"] as const;

export function checkArticle(i: {
  title?: string;
  body?: string;
  category?: string;
}): string | null {
  if (!i.title || i.title.trim().length < 5)
    return "Give the article a title of at least 5 characters.";
  if (!i.body || i.body.trim().length < 30)
    return "The article needs at least 30 characters of help text.";
  if (i.category && !(KB_CATEGORIES as readonly string[]).includes(i.category))
    return "Pick a valid category.";
  return null;
}

export function normaliseTags(tags: string[] | undefined): string[] {
  return [...new Set((tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 8);
}

type Searchable = {
  title: string;
  body: string;
  tags: string[];
  helpful: number;
  notHelpful: number;
};

// Title hit 5, tag hit 3, body hit 1 per term; helpful votes break ties. Zero-score articles are dropped.
export function scoreArticle(a: Searchable, query: string): number {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 1);
  if (terms.length === 0) return 0;
  const title = a.title.toLowerCase(),
    body = a.body.toLowerCase();
  let score = 0;
  for (const t of terms) {
    if (title.includes(t)) score += 5;
    if (a.tags.some((x) => x.includes(t))) score += 3;
    if (body.includes(t)) score += 1;
  }
  return score === 0 ? 0 : score + Math.max(0, a.helpful - a.notHelpful) / 100;
}

export function rankArticles<T extends Searchable>(list: T[], query: string, limit = 10): T[] {
  return list
    .map((a) => ({ a, s: scoreArticle(a, query) }))
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s)
    .slice(0, limit)
    .map((x) => x.a);
}
