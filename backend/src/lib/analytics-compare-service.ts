// A31 ANA018/019/029-033/035/045 — cohort/course comparison with filters, thresholds, privacy-safe groups, access log.
import { prisma } from "./prisma.js";
import * as R from "./analytics-compare-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};
type Actor = { id: string; role: string };
const SETTING_KEY = "analytics.thresholds";

export async function getThresholds(): Promise<R.Thresholds> {
  const row = await prisma.systemSetting.findUnique({ where: { key: SETTING_KEY } });
  return R.mergeThresholds(row?.value);
}
export async function saveThresholds(actor: Actor, patch: Partial<R.Thresholds>) {
  const bad = R.checkThresholds(patch);
  if (bad) fail(400, bad);
  const next = { ...(await getThresholds()), ...patch };
  await prisma.systemSetting.upsert({
    where: { key: SETTING_KEY },
    create: { key: SETTING_KEY, value: next, updatedById: actor.id },
    update: { value: next, updatedById: actor.id },
  });
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: "ANALYTICS_THRESHOLDS_CHANGED",
      entityType: "SystemSetting",
      entityId: SETTING_KEY,
    },
  });
  return next;
}

async function rows(by: "intake" | "course", f: R.Filters): Promise<R.Row[]> {
  const enr = await prisma.enrollment.findMany({
    where: {
      ...(f.from || f.to
        ? { createdAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } }
        : {}),
      ...(f.unitId ? { unitId: f.unitId } : {}),
      ...(f.programmeId ? { unit: { programmeId: f.programmeId } } : {}),
      ...(f.intake ? { student: { intake: f.intake } } : {}),
    },
    select: {
      studentId: true,
      courseId: true,
      status: true,
      student: { select: { userId: true, intake: true } },
      course: { select: { id: true, title: true } },
    },
    take: 20000,
  });
  const courseIds = [...new Set(enr.map((e) => e.courseId).filter((x): x is string => !!x))];
  const studentIds = [...new Set(enr.map((e) => e.studentId))];
  const attRange =
    f.from || f.to
      ? { sessionDate: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } }
      : {};
  const [att, subs] = await Promise.all([
    prisma.attendanceRecord.findMany({
      where: { studentId: { in: studentIds }, courseId: { in: courseIds }, ...attRange },
      select: { studentId: true, courseId: true, status: true },
      take: 100000,
    }),
    prisma.submission.findMany({
      where: {
        studentUserId: { in: [...new Set(enr.map((e) => e.student.userId))] },
        score: { not: null },
        assessment: { courseId: { in: courseIds } },
      },
      select: {
        studentUserId: true,
        score: true,
        assessment: { select: { courseId: true, totalMarks: true } },
      },
      take: 100000,
    }),
  ]);
  const a = new Map<string, { p: number; t: number }>();
  for (const r of att) {
    if (r.status === "EXCUSED") continue;
    const k = `${r.studentId}|${r.courseId}`;
    const e = a.get(k) ?? { p: 0, t: 0 };
    e.t++;
    if (r.status === "PRESENT" || r.status === "LATE") e.p++;
    a.set(k, e);
  }
  const sc = new Map<string, number[]>();
  for (const s of subs) {
    if (!s.assessment?.totalMarks || s.score === null) continue;
    const k = `${s.studentUserId}|${s.assessment.courseId}`;
    sc.set(k, [...(sc.get(k) ?? []), (s.score / s.assessment.totalMarks) * 100]);
  }
  return enr.map((e) => {
    const x = a.get(`${e.studentId}|${e.courseId}`),
      ss = sc.get(`${e.student.userId}|${e.courseId}`);
    return {
      group: by === "intake" ? e.student.intake : (e.courseId ?? "none"),
      groupLabel: by === "intake" ? e.student.intake : (e.course?.title ?? "No course"),
      studentId: e.studentId,
      status: e.status,
      attendancePresent: x?.p ?? 0,
      attendanceTotal: x?.t ?? 0,
      scorePercent: ss?.length ? ss.reduce((p, c) => p + c, 0) / ss.length : null,
    };
  });
}

export async function compare(
  actor: Actor,
  view: "cohorts" | "courses",
  query: Record<string, unknown>,
) {
  const { filters, problem } = R.parseFilters(query);
  if (problem) fail(400, problem);
  const t = await getThresholds();
  const out = R.compareGroups(await rows(view === "cohorts" ? "intake" : "course", filters), t);
  await prisma.analyticsAccessLog
    .create({
      data: {
        userId: actor.id,
        role: actor.role,
        ...R.accessLogEntry(view, filters, out.groups.length),
      },
    })
    .catch(() => undefined);
  return {
    view,
    filters: R.filterSummary(filters),
    thresholds: t,
    groups: out.groups,
    hiddenSmallGroups: out.hiddenGroups,
    spread: R.spread(out.groups),
  };
}

export async function accessLog(days = 30) {
  const since = new Date(Date.now() - Math.max(1, Math.min(days, 365)) * 86_400_000);
  const rowsL = await prisma.analyticsAccessLog.findMany({
    where: { createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rowsL.map((r) => r.userId))] } },
    select: { id: true, email: true },
  });
  const m = new Map(users.map((u) => [u.id, u.email]));
  return rowsL.map((r) => ({
    id: r.id,
    who: m.get(r.userId) ?? r.userId,
    role: r.role,
    view: r.view,
    filters: r.filters,
    groupsShown: r.groupsShown,
    at: r.createdAt,
  }));
}

export async function filterOptions() {
  const [programmes, units, intakes] = await Promise.all([
    prisma.programme.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
      take: 200,
    }),
    prisma.unit.findMany({
      select: { id: true, title: true, programmeId: true },
      orderBy: { title: "asc" },
      take: 600,
    }),
    prisma.student.findMany({
      select: { intake: true },
      distinct: ["intake"],
      orderBy: { intake: "desc" },
      take: 60,
    }),
  ]);
  return { programmes, units, intakes: intakes.map((i) => i.intake) };
}
