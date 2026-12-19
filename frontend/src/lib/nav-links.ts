// A26 (UX001) — merge a page's own sidebar list with the shared admin list, so a screen added later shows in every admin page's menu.
// Pure; no imports. Order: the page's own links first (unchanged), then shared entries it did not already list.
export type NavEntry = { to: string; label: string };
export function mergeNavLinks<T extends NavEntry>(own: T[], shared: NavEntry[]): (T | NavEntry)[] {
  const seen = new Set(own.map((l) => l.to));
  const extra = shared.filter((l) => !seen.has(l.to));
  return extra.length ? [...own, ...extra] : own;
}
