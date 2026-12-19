// A32 ATT013 — attendance warnings: students under the policy's amber or red line are told (once per cooldown, escalation always), and each warning is logged.
import { prisma } from "./prisma.js";
import { attendanceRate } from "./attendance-rules.js";
import { warningDue, warningText } from "./attendance-ops-rules.js";
import { getAttendancePolicy } from "./attendance-policy-service.js";
import { courseRoster } from "./enrolment-service-db.js";

export async function runWarnings(courseId: string, now = new Date()) {
  const policy = await getAttendancePolicy();
  const roster = await courseRoster(courseId, false);
  if (!roster) throw Object.assign(new Error("Course not found."), { status: 404 });
  const rows = await prisma.attendanceRecord.findMany({
    where: { courseId },
    select: { studentId: true, status: true, present: true },
    take: 20_000,
  });
  const by = new Map<string, typeof rows>();
  for (const r of rows) by.set(r.studentId, [...(by.get(r.studentId) ?? []), r]);
  const sent: { studentId: string; level: string; percent: number }[] = [];
  for (const p of roster.rows) {
    const rate = attendanceRate(by.get(p.studentId) ?? []);
    const last = await prisma.attendanceWarning.findFirst({
      where: { studentId: p.studentId, courseId },
      orderBy: { createdAt: "desc" },
      select: { level: true, createdAt: true },
    });
    const level = warningDue({
      rate: rate.rate,
      counted: rate.counted,
      lastWarning: last,
      policy,
      now,
    });
    if (!level || rate.rate === null) continue;
    const st = await prisma.student.findUnique({
      where: { id: p.studentId },
      select: { userId: true },
    });
    if (!st) continue;
    const t = warningText(level, rate.rate, roster.title);
    await prisma.notification.create({
      data: { userId: st.userId, channel: "in_app", title: t.title, body: t.body, sentAt: now },
    });
    await prisma.attendanceWarning.create({
      data: { studentId: p.studentId, courseId, level, percent: rate.rate },
    });
    sent.push({ studentId: p.studentId, level, percent: rate.rate });
  }
  return { courseId, checked: roster.rows.length, sent };
}
export async function warningHistory(courseId: string) {
  return prisma.attendanceWarning.findMany({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
