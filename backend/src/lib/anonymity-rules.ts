// A15 (PRV024, PRV025, PRV028) — minimum group size before results are shown or exported without names.
// Below this many people a "pseudonymised" or "aggregated" row can be traced back to someone from context alone.
export const MIN_GROUP_SIZE = 5;
export const groupLargeEnough = (n: number, min = MIN_GROUP_SIZE): boolean =>
  Number.isFinite(n) && n >= min;

/** Keeps only groups big enough to publish; reports how many were held back. */
export function suppressSmallGroups<T extends { count: number }>(
  groups: T[],
  min = MIN_GROUP_SIZE,
): { shown: T[]; suppressed: number } {
  const shown = groups.filter((g) => groupLargeEnough(g.count, min));
  return { shown, suppressed: groups.length - shown.length };
}
