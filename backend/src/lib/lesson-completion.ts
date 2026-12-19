// A6 (CNT024/CNT027) — who may mark which lesson complete.
//
// POST/DELETE /content/lessons/:id/complete and POST /content/progress/sync only looked up the lesson by id. Any signed-in
// student could mark ANY lesson complete — in a course they were not enrolled in, or an unpublished draft — which inflates
// course-completion percentages and can feed certificate eligibility. Completion now needs a lesson the student can see.

export type LessonVisibility = {
  id: string;
  isPublished: boolean;
  approvalStatus: string;
  courseId: string;
};

/** A lesson is completable when students can currently see it. */
export function isCompletable(
  l: Pick<LessonVisibility, "isPublished" | "approvalStatus">,
): boolean {
  return l.isPublished && l.approvalStatus !== "rejected";
}

export type SyncItem = { lessonId: string; action: "complete" | "incomplete" };
export type SyncDecision = {
  lessonId: string;
  action: "complete" | "incomplete";
  allowed: boolean;
  reason?: string;
};

/**
 * Decide each queued offline action. `lessons` are the lessons that exist; `enrolledCourseIds` the courses the student may
 * access. Un-completing is always allowed for a lesson the student has progress on, so stale marks can be removed.
 */
export function decideSync(
  items: SyncItem[],
  lessons: LessonVisibility[],
  enrolledCourseIds: Set<string>,
): SyncDecision[] {
  const byId = new Map(lessons.map((l) => [l.id, l]));
  return items.map((it) => {
    const l = byId.get(it.lessonId);
    if (!l) return { ...it, allowed: false, reason: "Lesson not found." };
    if (!enrolledCourseIds.has(l.courseId))
      return { ...it, allowed: false, reason: "You are not enrolled in this course." };
    if (it.action === "complete" && !isCompletable(l))
      return { ...it, allowed: false, reason: "This lesson is not available yet." };
    return { ...it, allowed: true };
  });
}
