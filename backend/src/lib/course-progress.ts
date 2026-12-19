// A6b (CRS038) — course progress arithmetic shared by the progress reports, exports and dashboards.
//
// Gaps these close:
//  * every report counted a learner's completed lessons across ALL the course's lessons but divided by the PUBLISHED
//    ones, so a lesson that was completed and then unpublished pushed a learner past 100% (and out of every bucket);
//  * the completion-distribution buckets left gaps (25 < x < 25.01, 99.99 < x < 100) and dropped anyone over 100%.
// Pure functions, no database imports.

const r1 = (n: number) => Math.round(n * 10) / 10;

/** done/total as a percentage with one decimal, never above 100 or below 0; null when there is nothing to complete. */
export function percentOf(done: number, total: number): number | null {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return null;
  return Math.min(100, Math.max(0, r1((done / total) * 100)));
}

/** Completed lessons that are still part of the course (published). `done` may include lessons since unpublished. */
export function countCompleted(
  completedLessonIds: Iterable<string>,
  publishedLessonIds: Set<string>,
): number {
  let n = 0;
  for (const id of new Set(completedLessonIds)) if (publishedLessonIds.has(id)) n++;
  return n;
}

export type Bucket = { label: string; students: number };

/** Gap-free completion buckets: 0%, 1–25%, 26–50%, 51–75%, 76–99%, 100%. Every percentage falls in exactly one. */
export function completionBuckets(percents: number[]): Bucket[] {
  const edges: [string, (p: number) => boolean][] = [
    ["0%", (p) => p <= 0],
    ["1–25%", (p) => p > 0 && p <= 25],
    ["26–50%", (p) => p > 25 && p <= 50],
    ["51–75%", (p) => p > 50 && p <= 75],
    ["76–99%", (p) => p > 75 && p < 100],
    ["100%", (p) => p >= 100],
  ];
  return edges.map(([label, test]) => ({ label, students: percents.filter(test).length }));
}
