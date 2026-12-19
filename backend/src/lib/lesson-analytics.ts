// A6b (CNT049) — per-lesson analytics for the trainer: who opened it, who finished it, how long they spent.
//
// Gaps these close:
//  * completions were counted across every student who ever finished the lesson (withdrawn learners included) but divided
//    by the CURRENT roster, so a lesson could show more than 100% complete;
//  * views and viewers likewise included people no longer on the course;
//  * time on task was collected (heartbeats) and never reported;
//  * the screen printed "—%" when a percentage was unknown.
// Pure functions, no database imports.

export type LessonRow = { id: string; title: string; moduleTitle: string; published: boolean };
export type Roster = { studentIds: Set<string>; userIds: Set<string> };

export type LessonStat = {
  lessonId: string;
  title: string;
  moduleTitle: string;
  published: boolean;
  views: number;
  uniqueViewers: number;
  completions: number;
  /** Share of the current roster that has completed the lesson; never above 100. */
  completionPercent: number | null;
  /** Of the learners who opened the lesson, how many finished it. */
  finishRatePercent: number | null;
  /** Average minutes per learner who spent time on it. */
  avgMinutes: number | null;
};

const r1 = (n: number) => Math.round(n * 10) / 10;

export function buildLessonStats(
  lessons: LessonRow[],
  views: { lessonId: string; userId: string }[],
  completions: { lessonId: string; studentId: string }[],
  time: { lessonId: string; studentId: string; seconds: number }[],
  roster: Roster,
  userByStudent: Map<string, string>,
): LessonStat[] {
  const size = roster.studentIds.size;
  return lessons.map((l) => {
    const v = views.filter((x) => x.lessonId === l.id && roster.userIds.has(x.userId));
    const viewers = new Set(v.map((x) => x.userId));
    const done = new Set(
      completions
        .filter((c) => c.lessonId === l.id && roster.studentIds.has(c.studentId))
        .map((c) => c.studentId),
    );
    const spent = new Map<string, number>();
    for (const t of time)
      if (t.lessonId === l.id && roster.studentIds.has(t.studentId))
        spent.set(t.studentId, (spent.get(t.studentId) ?? 0) + t.seconds);
    const totalSeconds = [...spent.values()].reduce((a, b) => a + b, 0);
    // A learner who finished it counts as having opened it, even if the view record is missing (older data).
    const opened = new Set([
      ...viewers,
      ...[...done].map((s) => userByStudent.get(s)).filter((u): u is string => !!u),
    ]);
    return {
      lessonId: l.id,
      title: l.title,
      moduleTitle: l.moduleTitle,
      published: l.published,
      views: v.length,
      uniqueViewers: viewers.size,
      completions: done.size,
      completionPercent: size ? Math.min(100, r1((done.size / size) * 100)) : null,
      finishRatePercent: opened.size ? Math.min(100, r1((done.size / opened.size) * 100)) : null,
      avgMinutes: spent.size ? r1(totalSeconds / spent.size / 60) : null,
    };
  });
}

/** Published lessons nobody on the current roster has opened or finished. */
export function neverOpened(stats: LessonStat[]): { lessonId: string; title: string }[] {
  return stats
    .filter((s) => s.published && s.views === 0 && s.completions === 0)
    .map((s) => ({ lessonId: s.lessonId, title: s.title }));
}
