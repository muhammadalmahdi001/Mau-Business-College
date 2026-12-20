/** Readable addresses for tasks and tools: "/work/verification/plan-verification-for-a-period". The internal identifier never shows. */
export const slugify = (title: string): string =>
  title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/, "") || "task";

/** Finds the item whose title makes this address. Titles are unique inside one screen; if two ever match, the first wins. */
export function bySlug<T extends { title: string }>(items: T[], slug: string): T | undefined {
  const s = slug.toLowerCase();
  return items.find((x) => slugify(x.title) === s);
}
