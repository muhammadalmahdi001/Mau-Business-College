// A31 DASH015-021/023-026/029 — pure rules behind the student dashboard widgets. No prisma here.
const DAY = 86_400_000;

export type Live = {
  id: string;
  title: string;
  courseTitle: string;
  scheduledAt: Date;
  durationMinutes: number;
  status: string;
};
export function upcomingLive(rows: Live[], now: Date, limit = 5) {
  return rows
    .filter((r) => r.status === "SCHEDULED" || r.status === "LIVE")
    .filter(
      (r) =>
        r.status === "LIVE" ||
        r.scheduledAt.getTime() + r.durationMinutes * 60_000 >= now.getTime(),
    )
    .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime())
    .slice(0, limit)
    .map((r) => ({
      ...r,
      startsInMinutes: Math.round((r.scheduledAt.getTime() - now.getTime()) / 60_000),
      isLive: r.status === "LIVE",
    }));
}

export type Ann = {
  id: string;
  title: string;
  courseTitle: string;
  importance: string;
  sentAt: Date | null;
  status: string;
};
const RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
/** Recent, already-sent announcements; urgent first, then newest. `readIds` are ones the student has opened. */
export function recentAnnouncements(
  rows: Ann[],
  readIds: Set<string>,
  now: Date,
  days = 14,
  limit = 6,
) {
  return rows
    .filter(
      (r) => r.status === "SENT" && r.sentAt && now.getTime() - r.sentAt.getTime() <= days * DAY,
    )
    .map((r) => ({ ...r, unread: !readIds.has(r.id) }))
    .sort(
      (a, b) =>
        (RANK[a.importance] ?? 2) - (RANK[b.importance] ?? 2) ||
        b.sentAt!.getTime() - a.sentAt!.getTime(),
    )
    .slice(0, limit);
}

export type Sub = {
  id: string;
  title: string;
  submittedAt: Date;
  graded: boolean;
  feedback: string | null;
  gradedAt: Date | null;
  isDraft: boolean;
};
export const pendingGrading = (subs: Sub[]) =>
  subs
    .filter((s) => !s.isDraft && !s.graded)
    .sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime())
    .map((s) => ({
      id: s.id,
      title: s.title,
      waitingDays: 0 as number,
      submittedAt: s.submittedAt,
    }));
export function pendingGradingWithAge(subs: Sub[], now: Date) {
  return pendingGrading(subs).map((s) => ({
    ...s,
    waitingDays: Math.floor((now.getTime() - s.submittedAt.getTime()) / DAY),
  }));
}
/** Feedback the student has received in the window, newest first. */
export function recentFeedback(subs: Sub[], now: Date, days = 21, limit = 5) {
  return subs
    .filter(
      (s) =>
        s.graded &&
        s.gradedAt &&
        (s.feedback ?? "").trim() &&
        now.getTime() - s.gradedAt.getTime() <= days * DAY,
    )
    .sort((a, b) => b.gradedAt!.getTime() - a.gradedAt!.getTime())
    .slice(0, limit)
    .map((s) => ({
      id: s.id,
      title: s.title,
      gradedAt: s.gradedAt!,
      excerpt: s.feedback!.trim().slice(0, 140),
    }));
}

export type Att = { courseTitle: string; status: string; at: Date };
export function attendanceSummary(rows: Att[], now: Date, days = 30) {
  const by = new Map<string, { present: number; total: number }>();
  for (const r of rows) {
    if (now.getTime() - r.at.getTime() > days * DAY) continue;
    if (r.status === "EXCUSED") continue; // excused sessions do not count against the student
    const e = by.get(r.courseTitle) ?? { present: 0, total: 0 };
    e.total++;
    if (r.status === "PRESENT" || r.status === "LATE") e.present++;
    by.set(r.courseTitle, e);
  }
  const courses = [...by.entries()]
    .map(([courseTitle, e]) => ({
      courseTitle,
      ...e,
      percent: Math.round((e.present / e.total) * 100),
    }))
    .sort((a, b) => a.percent - b.percent || a.courseTitle.localeCompare(b.courseTitle));
  const t = courses.reduce(
    (s, c) => ({ present: s.present + c.present, total: s.total + c.total }),
    { present: 0, total: 0 },
  );
  return {
    courses,
    overallPercent: t.total ? Math.round((t.present / t.total) * 100) : null,
    atRisk: courses.filter((c) => c.percent < 75).map((c) => c.courseTitle),
  };
}

export function competencySummary(total: number, records: { level: string }[]) {
  const achieved = records.filter((r) => r.level === "competent" || r.level === "advanced").length;
  return {
    total,
    achieved,
    developing: records.filter((r) => r.level === "developing").length,
    percent: total > 0 ? Math.min(100, Math.round((achieved / total) * 100)) : 0,
  };
}

export type Dated = { kind: "assignment" | "live"; id: string; title: string; at: Date };
export function deadlines(items: Dated[], now: Date, windowDays = 14, limit = 10) {
  return items
    .filter(
      (i) =>
        i.at.getTime() >= now.getTime() - DAY && i.at.getTime() <= now.getTime() + windowDays * DAY,
    )
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, limit)
    .map((i) => ({
      ...i,
      overdue: i.at.getTime() < now.getTime(),
      daysLeft: Math.ceil((i.at.getTime() - now.getTime()) / DAY),
    }));
}

export type Asg = { id: string; title: string; courseTitle: string; dueAt: Date };
/** Assignments the student has not handed in; overdue ones first. Drafts do not count as handed in. */
export function outstanding(asgs: Asg[], handedInIds: Set<string>, now: Date, limit = 8) {
  return asgs
    .filter((a) => !handedInIds.has(a.id))
    .map((a) => ({ ...a, overdue: a.dueAt.getTime() < now.getTime() }))
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.dueAt.getTime() - b.dueAt.getTime())
    .slice(0, limit);
}

export type Mark = { lessonId: string; title: string; courseId: string; courseTitle: string };
export const savedItems = (marks: Mark[], limit = 8) => marks.slice(0, limit);
export type Shortcut = { label: string; to: string };
/** Learning-resource shortcuts: fixed destinations, with the course shortcut only when the student is enrolled. */
export function resourceShortcuts(hasCourses: boolean): Shortcut[] {
  return [
    ...(hasCourses
      ? [
          { label: "My courses", to: "/student/courses" },
          { label: "Learning", to: "/student/learning" },
        ]
      : []),
    { label: "Digital library", to: "/student/library" },
    { label: "Workplace assignments", to: "/student/workplace-assignments" },
  ];
}

export type Lesson = {
  id: string;
  title: string;
  courseId: string;
  courseTitle: string;
  moduleOrder: number;
  order: number;
};
/** For each course, the first published lesson the student has not completed (course path order). */
export function recommendedNext(lessons: Lesson[], completed: Set<string>, limit = 5) {
  const first = new Map<string, Lesson>();
  for (const l of [...lessons].sort((a, b) => a.moduleOrder - b.moduleOrder || a.order - b.order)) {
    if (completed.has(l.id) || first.has(l.courseId)) continue;
    first.set(l.courseId, l);
  }
  return [...first.values()]
    .sort((a, b) => a.courseTitle.localeCompare(b.courseTitle))
    .slice(0, limit)
    .map((l) => ({
      lessonId: l.id,
      title: l.title,
      courseId: l.courseId,
      courseTitle: l.courseTitle,
    }));
}

export const WIDGET_KEYS = [
  "live",
  "announcements",
  "grading",
  "feedback",
  "attendance",
  "competency",
  "shortcuts",
  "saved",
  "recommended",
  "deadlines",
  "outstanding",
] as const;
export type Prefs = {
  hidden: string[];
  density: "comfortable" | "compact";
  textScale: "normal" | "large" | "xlarge";
};
export const DEFAULT_PREFS: Prefs = { hidden: [], density: "comfortable", textScale: "normal" };
export function checkPrefs(p: {
  hidden?: unknown;
  density?: unknown;
  textScale?: unknown;
}): string | null {
  if (
    p.hidden !== undefined &&
    (!Array.isArray(p.hidden) ||
      p.hidden.some((h) => !(WIDGET_KEYS as readonly string[]).includes(h as string)))
  )
    return "Unknown widget in the hidden list.";
  if (p.hidden !== undefined && new Set(p.hidden as string[]).size >= WIDGET_KEYS.length)
    return "Keep at least one widget visible.";
  if (p.density !== undefined && p.density !== "comfortable" && p.density !== "compact")
    return "Density must be comfortable or compact.";
  if (p.textScale !== undefined && !["normal", "large", "xlarge"].includes(p.textScale as string))
    return "Text size must be normal, large or xlarge.";
  return null;
}
export const mergePrefs = (
  stored: Partial<Prefs> | null | undefined,
  patch: Partial<Prefs>,
): Prefs => ({
  ...DEFAULT_PREFS,
  ...(stored ?? {}),
  ...patch,
  hidden: [...new Set(patch.hidden ?? stored?.hidden ?? [])],
});
