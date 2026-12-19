// A44 COL030 — abuse and harassment reporting: a confidential route that can be anonymous, starts higher on the escalation ladder than ordinary post reports, spots repeat targets, and tells the reporter what happens.
import { prisma } from "./prisma.js";
import {
  reportProblems,
  severityFor,
  startLevel,
  harassmentPattern,
  LADDER,
} from "./a44-col-rules.js";
import {
  fail,
  audit,
  notify,
  activeUsersWithRole,
  mustBeRole,
  MODERATORS,
  type Actor,
} from "./a44-kit.js";

export async function report(
  actor: Actor,
  input: {
    courseId?: string;
    againstUserId: string;
    category: string;
    detail: string;
    anonymous?: boolean;
    postId?: string;
  },
) {
  if (input.againstUserId === actor.id) fail(400, "You can't report yourself.");
  if (!["abuse", "harassment", "hate", "threat", "privacy"].includes(input.category))
    fail(400, "Choose abuse, harassment, hate, threat or privacy.");
  const p = reportProblems(input);
  if (p.length) fail(400, p[0]);
  const prior = await prisma.a44CaseReport.findMany({
    where: { kind: "harassment", subjectId: input.againstUserId },
    select: { subjectId: true, createdAt: true },
    take: 100,
  });
  const pat = harassmentPattern(prior, input.againstUserId);
  const sev =
    pat.repeat && severityFor(input.category, input.detail) !== "critical"
      ? "high"
      : severityFor(input.category, input.detail);
  const r = await prisma.a44CaseReport.create({
    data: {
      kind: "harassment",
      courseId: input.courseId ?? null,
      subjectType: "user",
      subjectId: input.againstUserId,
      reporterId: actor.id,
      anonymousReporter: !!input.anonymous,
      category: input.category,
      severity: sev,
      detail: input.detail.trim() + (input.postId ? `\n[post ${input.postId}]` : ""),
      escalationLevel: Math.max(1, startLevel(sev)),
    },
  });
  for (const role of LADDER[r.escalationLevel].roles)
    for (const u of await activeUsersWithRole(role, 3))
      await notify(
        u,
        `Confidential ${sev} report`,
        `${input.category}${pat.repeat ? " (repeat target)" : ""}. Open the moderation queue.`,
      );
  await audit(actor.id, "col.harassment.report", "A44CaseReport", r.id, {
    severity: sev,
    repeat: pat.repeat,
  });
  return {
    id: r.id,
    severity: sev,
    respondWithinHours: LADDER[r.escalationLevel].hours,
    message: "Your report was received in confidence. Staff will respond within the time shown.",
  };
}
export async function mine(actor: Actor) {
  return prisma.a44CaseReport.findMany({
    where: { kind: "harassment", reporterId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      category: true,
      status: true,
      severity: true,
      resolution: true,
      createdAt: true,
    },
  });
}
export async function staffView(actor: Actor, id: string) {
  mustBeRole(actor, MODERATORS, "Harassment reports are handled by senior staff.");
  const r = await prisma.a44CaseReport.findUnique({ where: { id } });
  if (!r || r.kind !== "harassment") return fail(404, "Report not found.");
  await audit(actor.id, "col.harassment.view", "A44CaseReport", id, {});
  const others = await prisma.a44CaseReport.count({
    where: { kind: "harassment", subjectId: r.subjectId, id: { not: id } },
  });
  return {
    ...r,
    reporterId: r.anonymousReporter ? null : r.reporterId,
    otherReportsAboutThisPerson: others,
  };
}
export async function close(actor: Actor, id: string, resolution: string) {
  mustBeRole(actor, MODERATORS, "Only senior staff close harassment reports.");
  if (resolution.trim().length < 10) fail(400, "Record the outcome (10 characters or more).");
  const r = await prisma.a44CaseReport.findUnique({ where: { id } });
  if (!r || r.kind !== "harassment") return fail(404, "Report not found.");
  if (r.status === "resolved") fail(409, "Already closed.");
  await prisma.a44CaseReport.update({
    where: { id },
    data: { status: "resolved", resolution, resolvedById: actor.id, resolvedAt: new Date() },
  });
  await notify(
    r.reporterId,
    "Your report was closed",
    "Staff reviewed your confidential report and recorded an outcome.",
  );
  await audit(actor.id, "col.harassment.close", "A44CaseReport", id, {});
  return { id, status: "resolved" };
}
