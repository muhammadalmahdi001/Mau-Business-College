// A26 (ADM008 / ADM010) — pure rules for the admin content + assessment catalogue.
// No prisma here: the route feeds plain rows in, so these are testable without a database.
export const CONTENT_ADMIN_ROLES = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "QA_OFFICER",
  "EXAMINATION_OFFICER",
] as const;

export interface LessonRow {
  courseId: string;
  isPublished: boolean;
  approvalStatus: string;
}
export interface AssessmentRow {
  courseId: string;
  isDraft: boolean;
  resultsPublished: boolean;
}
export interface CourseRow {
  id: string;
  title: string;
  publishedAt: Date | null;
}

export interface LessonCounts {
  published: number;
  pendingReview: number;
  draft: number;
  rejected: number;
  total: number;
}
export interface AssessmentCounts {
  draft: number;
  published: number;
  resultsPublished: number;
  total: number;
}
export interface CatalogueRow {
  courseId: string;
  title: string;
  courseLive: boolean;
  lessons: LessonCounts;
  assessments: AssessmentCounts;
}

export function lessonBucket(
  l: Pick<LessonRow, "isPublished" | "approvalStatus">,
): "published" | "pendingReview" | "rejected" | "draft" {
  if (l.approvalStatus === "pending_review") return "pendingReview";
  if (l.approvalStatus === "rejected") return "rejected";
  return l.isPublished ? "published" : "draft";
}

const emptyLessons = (): LessonCounts => ({
  published: 0,
  pendingReview: 0,
  draft: 0,
  rejected: 0,
  total: 0,
});
const emptyAssessments = (): AssessmentCounts => ({
  draft: 0,
  published: 0,
  resultsPublished: 0,
  total: 0,
});

export function buildCatalogue(
  courses: CourseRow[],
  lessons: LessonRow[],
  assessments: AssessmentRow[],
): CatalogueRow[] {
  const byId = new Map<string, CatalogueRow>();
  for (const c of courses) {
    byId.set(c.id, {
      courseId: c.id,
      title: c.title,
      courseLive: !!c.publishedAt,
      lessons: emptyLessons(),
      assessments: emptyAssessments(),
    });
  }
  for (const l of lessons) {
    const row = byId.get(l.courseId);
    if (!row) continue;
    row.lessons[lessonBucket(l)] += 1;
    row.lessons.total += 1;
  }
  for (const a of assessments) {
    const row = byId.get(a.courseId);
    if (!row) continue;
    if (a.isDraft) row.assessments.draft += 1;
    else row.assessments.published += 1;
    if (a.resultsPublished) row.assessments.resultsPublished += 1;
    row.assessments.total += 1;
  }
  return [...byId.values()].sort((a, b) => a.title.localeCompare(b.title));
}

export function catalogueTotals(rows: CatalogueRow[]) {
  const t = { courses: rows.length, lessons: emptyLessons(), assessments: emptyAssessments() };
  for (const r of rows) {
    for (const k of Object.keys(t.lessons) as (keyof LessonCounts)[]) t.lessons[k] += r.lessons[k];
    for (const k of Object.keys(t.assessments) as (keyof AssessmentCounts)[])
      t.assessments[k] += r.assessments[k];
  }
  return t;
}

/** Admin unpublish of a lesson: only a published lesson can be unpublished, and a reason is required for the audit trail. */
export function unpublishProblem(
  lesson: { isPublished: boolean } | null,
  reason: string,
): string | null {
  if (!lesson) return "Lesson not found.";
  if (!lesson.isPublished) return "This lesson is not published.";
  if (reason.trim().length < 5)
    return "Give a reason of at least 5 characters (it goes in the audit log).";
  if (reason.length > 500) return "Reason is too long (500 characters at most).";
  return null;
}
