// A9 (STU050) — the learning half of "download my data". The account export already carried the record, fees, marks,
// notifications and tickets, but nothing the student wrote or did while learning. This shapes those rows with explicit
// field lists (no internal ids of other people, no staff notes) and says plainly when a list was cut short.
// Pure functions, no database imports.

export const EXPORT_LIST_LIMIT = 2000;

export type Capped<T> = { items: T[]; truncated: boolean };

/** Rows are fetched with limit+1 so a cut-short list can be flagged instead of silently looking complete. */
export function capped<T>(rows: T[], limit = EXPORT_LIST_LIMIT): Capped<T> {
  return { items: rows.slice(0, limit), truncated: rows.length > limit };
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export type LearningRows = {
  notebook: {
    title: string;
    content: string;
    sourceType: string;
    createdAt: Date;
    unit?: { code: string; title: string } | null;
  }[];
  portfolio: {
    title: string;
    description: string | null;
    category: string;
    linkUrl: string | null;
    addedAt: Date;
  }[];
  lessonNotes: { body: string; createdAt: Date; lesson?: { title: string } | null }[];
  bookmarks: { createdAt: Date; lesson?: { title: string } | null }[];
  lessonProgress: { completedAt: Date; lesson?: { title: string } | null }[];
  forumPosts: { body: string; createdAt: Date; forum?: { title: string } | null }[];
  courseFeedback: {
    type: string;
    rating: number;
    comment: string | null;
    createdAt: Date;
    course?: { title: string } | null;
  }[];
};

export function shapeLearningExport(r: LearningRows) {
  const lists = {
    studyJournal: capped(
      r.notebook.map((n) => ({
        title: n.title,
        content: n.content,
        source: n.sourceType,
        unit: n.unit ? `${n.unit.code} ${n.unit.title}` : null,
        savedAt: iso(n.createdAt),
      })),
    ),
    portfolio: capped(
      r.portfolio.map((p) => ({
        title: p.title,
        description: p.description,
        category: p.category,
        link: p.linkUrl,
        addedAt: iso(p.addedAt),
      })),
    ),
    lessonNotes: capped(
      r.lessonNotes.map((n) => ({
        lesson: n.lesson?.title ?? null,
        note: n.body,
        writtenAt: iso(n.createdAt),
      })),
    ),
    bookmarks: capped(
      r.bookmarks.map((b) => ({ lesson: b.lesson?.title ?? null, savedAt: iso(b.createdAt) })),
    ),
    lessonsCompleted: capped(
      r.lessonProgress.map((p) => ({
        lesson: p.lesson?.title ?? null,
        completedAt: iso(p.completedAt),
      })),
    ),
    forumPosts: capped(
      r.forumPosts.map((p) => ({
        forum: p.forum?.title ?? null,
        post: p.body,
        postedAt: iso(p.createdAt),
      })),
    ),
    courseFeedbackGiven: capped(
      r.courseFeedback.map((f) => ({
        course: f.course?.title ?? null,
        about: f.type,
        rating: f.rating,
        comment: f.comment,
        givenAt: iso(f.createdAt),
      })),
    ),
  };
  return {
    ...Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.items])),
    truncatedLists: Object.entries(lists)
      .filter(([, v]) => v.truncated)
      .map(([k]) => k),
  };
}
