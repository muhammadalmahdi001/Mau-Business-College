// A4 (DASH012/013/022) — pure helpers for the student dashboard.
export type ActivityItem = {
  type: "submitted" | "graded" | "lesson_completed";
  title: string;
  at: Date;
};

export function mergeActivity(groups: ActivityItem[][], limit = 8): ActivityItem[] {
  return groups
    .flat()
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, limit);
}

export function percent(done: number, total: number): number {
  return total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
}

/** An assignment is visible to students only when published and past its release time. */
export function assignmentVisible(
  a: { status: string; releaseAt: Date | null },
  now: Date,
): boolean {
  return a.status === "PUBLISHED" && (!a.releaseAt || a.releaseAt <= now);
}
