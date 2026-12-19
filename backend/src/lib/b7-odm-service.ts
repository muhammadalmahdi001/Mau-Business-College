// B7 TVC-028 ODeL delivery monitoring: measures computed from live sessions, logins, marking and feedback, rated against thresholds.
import { prisma } from "./prisma.js";
import { audit, fail, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-odm-rules.js";

export const READ = [
  "QA_OFFICER",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
  "AUDITOR",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "REGISTRAR",
  "REGULATORY_INSPECTOR",
] as const;
export const WORK = ["QA_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"] as const;
const DAY = 86_400_000;

export async function thresholds() {
  const rows = await prisma.b7OdelThreshold.findMany();
  return R.DEFAULTS.map((d) => {
    const r = rows.find((x) => x.key === d.key);
    return { ...d, value: r && d.source === "institution" ? r.value : d.value };
  });
}
export async function setThreshold(actor: Actor, key: string, value: number) {
  may(WORK, actor, "Only quality or senior staff set thresholds.");
  const bad = R.thresholdProblem(key, value);
  if (bad) fail(400, bad);
  const d = R.DEFAULTS.find((x) => x.key === key)!;
  await prisma.b7OdelThreshold.upsert({
    where: { key },
    create: {
      key,
      label: d.label,
      value,
      unit: d.unit,
      source: d.source,
      clauseRef: d.clauseRef,
      updatedById: actor.id,
    },
    update: { value, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(actor, "ODM_THRESHOLD", "B7OdelThreshold", key, { value });
  return { key, value };
}
export async function measure(windowDays: number, courseId?: string) {
  const now = new Date();
  const since = new Date(now.getTime() - windowDays * DAY);
  const t = Object.fromEntries((await thresholds()).map((x) => [x.key, x.value]));
  const courseWhere = courseId ? { id: courseId } : { publishedAt: { not: null } };
  const courses = await prisma.course.findMany({
    where: courseWhere as never,
    select: { id: true },
  });
  const cids = courses.map((c) => c.id);
  const enr = await prisma.enrollment.findMany({
    where: { courseId: { in: cids }, status: "in_progress" },
    select: { studentId: true },
  });
  const sids = [...new Set(enr.map((e) => e.studentId))];
  const stu = await prisma.student.findMany({
    where: { id: { in: sids } },
    select: { id: true, user: { select: { lastLoginAt: true } } },
  });
  const inactiveCut = new Date(now.getTime() - t.inactive_days * DAY);
  const active = stu.filter((s) => s.user.lastLoginAt && s.user.lastLoginAt >= since).length;
  const inactive = stu.filter(
    (s) => !s.user.lastLoginAt || s.user.lastLoginAt < inactiveCut,
  ).length;
  const live = await prisma.liveClassSession.findMany({
    where: { courseId: { in: cids }, scheduledAt: { gte: since, lte: now } },
    select: { status: true },
  });
  const subs = await prisma.submission.findMany({
    where: { isDraft: false, submittedAt: { gte: since }, assessment: { courseId: { in: cids } } },
    select: { studentUserId: true, assessmentId: true, submittedAt: true, gradedAt: true },
  });
  const days = subs
    .filter((s) => s.gradedAt)
    .map((s) => (s.gradedAt!.getTime() - s.submittedAt.getTime()) / DAY);
  const overdue = subs.filter(
    (s) => !s.gradedAt && now.getTime() - s.submittedAt.getTime() > t.marking_days_max * DAY,
  ).length;
  const fb = await prisma.courseFeedback.findMany({
    where: { courseId: { in: cids }, createdAt: { gte: since }, type: "course" },
    select: { studentId: true },
  });
  const perPair = new Map<string, number>();
  for (const s of subs)
    perPair.set(
      `${s.studentUserId}|${s.assessmentId}`,
      (perPair.get(`${s.studentUserId}|${s.assessmentId}`) ?? 0) + 1,
    );
  const maxS = Math.max(0, ...perPair.values());
  const m: R.Metrics = {
    learners: stu.length,
    activeLearners: active,
    inactiveLearners: inactive,
    liveScheduled: live.length,
    liveHeld: live.filter((l) => l.status === "ENDED").length,
    liveCancelled: live.filter((l) => l.status === "CANCELLED").length,
    markingMedianDays: R.median(days),
    markingOverdue: overdue,
    feedbackResponses: new Set(fb.map((f) => f.studentId)).size,
    maxSittingsSeen: maxS,
    overSittings: [...perPair.values()].filter((n) => n > t.max_sittings).length,
  };
  const rag = R.rate(m, t);
  return {
    windowDays,
    courses: cids.length,
    metrics: m,
    rag,
    overall: R.overall(rag),
    thresholds: await thresholds(),
  };
}
export async function board(actor: Actor, windowDays: number, courseId?: string) {
  may(READ, actor, "ODeL monitoring is for quality and senior staff.");
  if (![14, 30, 60, 90].includes(windowDays)) fail(400, "Choose 14, 30, 60 or 90 days.");
  const live = await measure(windowDays, courseId);
  const snaps = await prisma.b7OdelSnapshot.findMany({ orderBy: { takenAt: "desc" }, take: 12 });
  return {
    ...live,
    canWork: (WORK as readonly string[]).includes(actor.role),
    history: snaps
      .map((s) => ({
        id: s.id,
        takenAt: s.takenAt,
        windowDays: s.windowDays,
        overall: (s.rag as { overall?: string }).overall ?? "none",
        metrics: s.metrics,
      }))
      .reverse(),
  };
}
export async function courseTable(actor: Actor, windowDays: number) {
  may(READ, actor, "ODeL monitoring is for quality and senior staff.");
  const cs = await prisma.course.findMany({
    where: { publishedAt: { not: null } },
    select: { id: true, title: true },
    take: 40,
  });
  const rows = [] as {
    id: string;
    title: string;
    learners: number;
    overall: string;
    active: number | null;
    live: number | null;
    marking: number | null;
  }[];
  for (const c of cs) {
    const x = await measure(windowDays, c.id);
    rows.push({
      id: c.id,
      title: c.title,
      learners: x.metrics.learners,
      overall: x.overall,
      active: x.rag.activeLearners.value,
      live: x.rag.liveHeld.value,
      marking: x.rag.marking.value,
    });
  }
  const order = { red: 0, amber: 1, none: 2, green: 3 } as Record<string, number>;
  return { items: rows.sort((a, b) => order[a.overall] - order[b.overall]) };
}
export async function snapshot(actor: Actor, windowDays: number) {
  may(WORK, actor, "Only quality or senior staff save a snapshot.");
  const x = await measure(windowDays);
  const row = await prisma.b7OdelSnapshot.create({
    data: {
      takenById: actor.id,
      windowDays,
      metrics: x.metrics as never,
      rag: { ...x.rag, overall: x.overall } as never,
    },
  });
  await audit(actor, "ODM_SNAPSHOT", "B7OdelSnapshot", row.id);
  return { id: row.id, overall: x.overall };
}
