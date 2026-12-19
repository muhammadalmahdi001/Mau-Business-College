// A45 INTG009 — course-completion synchronisation: when an enrolment is completed it is queued as a signed message for the student information system (matched by registration number); sending retries with growing delays up to 8 times, incomplete records are held back with the reason, and the registry sees what is pending or stuck.
import { prisma } from "./prisma.js";
import {
  completionPayloadProblems,
  nextAttemptAt,
  MAX_ATTEMPTS,
  signBody,
  type CompletionPayload,
} from "./a45-intg-rules.js";
import { reportOutcome } from "./integration-failure-alerts-service.js";
import {
  fail,
  audit,
  bounded,
  env,
  asUrl,
  realHttp,
  mustRegistryIntg,
  mustViewIntg,
  notConfigured,
  type Actor,
  type Http,
} from "./a45-intg-kit.js";

export async function enqueue(actor: Actor | null, enrollmentId: string) {
  const e = await prisma.enrollment.findUnique({
    where: { id: enrollmentId },
    include: { student: { select: { id: true, studentNumber: true } } },
  });
  if (!e) return fail(404, "Enrolment not found.");
  if (e.status !== "completed") return fail(409, "Only completed enrolments are sent.");
  const live = await prisma.a45IntgCompletionOutbox.findFirst({
    where: { enrollmentId, status: { in: ["pending", "sent"] } },
  });
  if (live) return live;
  const payload: Partial<CompletionPayload> = {
    enrollmentId,
    studentRegNo: e.student.studentNumber ?? null,
    courseId: e.courseId,
    unitId: e.unitId,
    semester: e.semester,
    finalGrade: e.finalGrade,
    completedAt: e.createdAt.toISOString(),
  };
  const probs = completionPayloadProblems(payload);
  const row = await prisma.a45IntgCompletionOutbox.create({
    data: {
      enrollmentId,
      studentId: e.student.id,
      courseId: e.courseId,
      payload: payload as never,
      status: probs.length ? "held" : "pending",
      lastError: probs.length ? probs.join(" ") : null,
    },
  });
  if (actor)
    await audit(actor.id, "intg.completion.enqueue", "A45IntgCompletionOutbox", row.id, {
      status: row.status,
    });
  return row;
}
/** Sends everything that is due. The transport is injectable; with no SIS configured nothing is attempted. */
export async function flush(
  actor: Actor | null,
  http: Http = realHttp,
  now = new Date(),
  force = false,
) {
  if (actor) mustRegistryIntg(actor);
  const url = env("SIS_URL"),
    secret = env("SIS_SECRET");
  if (!force && (!url || !secret))
    return notConfigured("The student information system link", "SIS_URL and SIS_SECRET");
  const due = await prisma.a45IntgCompletionOutbox.findMany({
    where: { status: "pending", nextAttemptAt: { lte: now } },
    orderBy: { createdAt: "asc" },
    take: 50,
  });
  let sent = 0,
    failed = 0;
  for (const m of due) {
    const body = JSON.stringify(m.payload);
    const ts = Math.floor(now.getTime() / 1000);
    const sig = signBody(secret, body, ts);
    try {
      const r = await http(`${asUrl(url)}/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lms-timestamp": sig.timestamp,
          "x-lms-signature": sig.signature,
          "idempotency-key": m.enrollmentId,
        },
        body,
      });
      if (r.status >= 200 && r.status < 300) {
        await prisma.a45IntgCompletionOutbox.update({
          where: { id: m.id },
          data: { status: "sent", sentAt: now, lastError: null, attempts: m.attempts + 1 },
        });
        sent++;
        await reportOutcome("sis-completions", true);
        continue;
      }
      throw new Error(`SIS answered ${r.status}`);
    } catch (e) {
      const attempts = m.attempts + 1;
      const dead = attempts >= MAX_ATTEMPTS;
      await prisma.a45IntgCompletionOutbox.update({
        where: { id: m.id },
        data: {
          attempts,
          status: dead ? "failed" : "pending",
          nextAttemptAt: nextAttemptAt(attempts, now),
          lastError: String((e as Error).message).slice(0, 300),
        },
      });
      failed++;
      await reportOutcome("sis-completions", false, e);
    }
  }
  return { due: due.length, sent, failed };
}
export async function retry(actor: Actor, id: string) {
  mustRegistryIntg(actor);
  const m = await prisma.a45IntgCompletionOutbox.findUnique({ where: { id } });
  if (!m) return fail(404, "Message not found.");
  if (m.status !== "failed" && m.status !== "held")
    return fail(409, "Only failed or held messages can be retried.");
  const p = completionPayloadProblems(m.payload as Partial<CompletionPayload>);
  if (p.length) return fail(409, p[0]);
  const u = await prisma.a45IntgCompletionOutbox.update({
    where: { id },
    data: { status: "pending", attempts: 0, nextAttemptAt: new Date(), lastError: null },
  });
  await audit(actor.id, "intg.completion.retry", "A45IntgCompletionOutbox", id, {});
  return u;
}
export async function queue(actor: Actor, status = "pending", limit = 100) {
  mustViewIntg(actor);
  return prisma.a45IntgCompletionOutbox.findMany({
    where: { status },
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 100, 1, 500),
  });
}
export async function summary(actor: Actor) {
  mustViewIntg(actor);
  const g = await prisma.a45IntgCompletionOutbox.groupBy({
    by: ["status"],
    _count: { _all: true },
  });
  return {
    configured: !!(env("SIS_URL") && env("SIS_SECRET")),
    counts: Object.fromEntries(g.map((x) => [x.status, x._count._all])),
  };
}
