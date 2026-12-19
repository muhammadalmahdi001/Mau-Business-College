// A10 (STU009/017/019/020/044) — rules for what a learner may see of their own lesson notes, saved lessons, downloads
// and learning history. Notes and history rows outlive the lesson they were written on: a lesson that has since been
// unpublished or rejected must not keep leaking its title through "My notes" or "Recent activity".
export type LessonStub = {
  id: string;
  title: string;
  isPublished: boolean;
  approvalStatus?: string | null;
};

export const LESSON_GONE = "Lesson no longer available";

export const lessonVisibleToLearner = (l: LessonStub | undefined | null): boolean =>
  !!l && l.isPublished && l.approvalStatus !== "rejected";

/** The title a learner may see for a lesson id (their own words stay; the lesson's title is withheld when it is hidden). */
export function learnerLessonTitle(l: LessonStub | undefined | null): string {
  return lessonVisibleToLearner(l) ? l!.title : LESSON_GONE;
}

export type ActivityEvent = {
  at: Date;
  type:
    | "LESSON_COMPLETED"
    | "ASSIGNMENT_SUBMITTED"
    | "ASSESSMENT_ATTEMPTED"
    | "LESSON_VIEWED"
    | "NOTE_ADDED"
    | "MATERIAL_DOWNLOADED";
  label: string;
};

/**
 * Newest first, capped. Repeated views of one lesson inside a window collapse to the latest, so ten refreshes do not
 * push real work (a submission, a completion) off the end of the list.
 */
export function mergeActivity(
  events: ActivityEvent[],
  opts: { limit?: number; collapseViewsMs?: number } = {},
): ActivityEvent[] {
  const limit = opts.limit ?? 100;
  const gap = opts.collapseViewsMs ?? 30 * 60_000;
  const sorted = [...events].sort((a, b) => b.at.getTime() - a.at.getTime());
  const lastView = new Map<string, number>();
  const out: ActivityEvent[] = [];
  for (const e of sorted) {
    if (e.type === "LESSON_VIEWED") {
      const prev = lastView.get(e.label);
      if (prev !== undefined && prev - e.at.getTime() < gap) continue;
      lastView.set(e.label, e.at.getTime());
    }
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

/** A download is only recorded and linked when the file behind the attachment still exists. */
export const canServeAttachment = (
  a: { downloadable: boolean; audience: string },
  asStaff: boolean,
  assetExists: boolean,
): { ok: boolean; status?: number; message?: string } => {
  if (a.audience === "STAFF" && !asStaff)
    return { ok: false, status: 404, message: "Attachment not found." };
  if (!a.downloadable && !asStaff)
    return {
      ok: false,
      status: 403,
      message: "This file can be viewed in the lesson but not downloaded.",
    };
  if (!assetExists)
    return {
      ok: false,
      status: 410,
      message: "This file is no longer available — ask your trainer to upload it again.",
    };
  return { ok: true };
};
