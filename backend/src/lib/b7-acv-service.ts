// B7 QMS-029 audit closure verification: an independent person confirms each resolved finding really is fixed before the audit closes.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-acv-rules.js";

export const WORK = ["QA_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"] as const;
export const READ = [...WORK, "AUDITOR", "REGISTRAR", "DEPARTMENT_HEAD"] as const;

export async function board(actor: Actor) {
  may(READ, actor, "Audit closure is visible to quality, audit and senior staff.");
  const now = new Date();
  const audits = await prisma.internalAudit.findMany({
    orderBy: { scheduledAt: "desc" },
    take: 60,
    include: { findings: true },
  });
  const fids = audits.flatMap((a) => a.findings.map((f) => f.id));
  const vs = await prisma.b7ClosureVerification.findMany({
    where: { findingId: { in: fids } },
    orderBy: { requestedAt: "desc" },
  });
  const who = await people([
    ...audits.map((a) => a.auditorId),
    ...vs.map((v) => v.verifierId),
    ...audits.flatMap((a) => a.findings.map((f) => f.resolvedById)),
  ]);
  return {
    methods: R.METHODS,
    verdicts: R.VERDICTS,
    canRequest: (WORK as readonly string[]).includes(actor.role),
    audits: audits.map((a) => {
      const findings = a.findings.map((f) => {
        const mine = vs.filter((v) => v.findingId === f.id);
        const latestDone = mine.find((v) => v.status === "done") ?? null;
        const pending = mine.find((v) => v.status === "requested") ?? null;
        return {
          id: f.id,
          description: f.description,
          severity: f.severity,
          status: f.status,
          evidenceUrl: f.evidenceUrl,
          resolvedBy: f.resolvedById ? nameOf(who, f.resolvedById) : null,
          resolvedAt: f.resolvedAt,
          pending: pending && {
            id: pending.id,
            verifier: nameOf(who, pending.verifierId),
            verifierId: pending.verifierId,
            method: pending.method,
            requestedAt: pending.requestedAt,
            late: R.overdue(f.severity, pending.requestedAt, now),
            mine: pending.verifierId === actor.id,
          },
          latest: latestDone && {
            verdict: latestDone.verdict,
            verifiedAt: latestDone.verifiedAt,
            verifier: nameOf(who, latestDone.verifierId),
            note: latestDone.note,
            checked: latestDone.checked,
          },
          rounds: mine.filter((v) => v.status === "done").length,
        };
      });
      const c = R.closure(
        findings.map((f) => ({ id: f.id, status: f.status, latest: f.latest?.verdict ?? null })),
      );
      return {
        id: a.id,
        title: a.title,
        scope: a.scope,
        status: a.status,
        auditor: nameOf(who, a.auditorId),
        scheduledAt: a.scheduledAt,
        findings,
        canClose: c.canClose && a.status !== "closed",
        waiting: c.waiting.length,
      };
    }),
    tally: {
      pending: vs.filter((v) => v.status === "requested").length,
      mine: vs.filter((v) => v.status === "requested" && v.verifierId === actor.id).length,
      failed: vs.filter((v) => v.verdict === "not_effective").length,
    },
  };
}
export async function candidates(actor: Actor, findingId: string) {
  may(WORK, actor, "Only quality or senior staff choose a verifier.");
  const f = await prisma.auditFinding.findUnique({
    where: { id: findingId },
    include: { audit: true },
  });
  if (!f) fail(404, "Finding not found.");
  const owners = await actionOwners(findingId);
  const u = await prisma.user.findMany({
    where: {
      isActive: true,
      role: {
        in: [
          "QA_OFFICER",
          "AUDITOR",
          "DEPUTY_PRINCIPAL",
          "PRINCIPAL",
          "DEPARTMENT_HEAD",
        ] as never[],
      },
    },
    select: { id: true },
  });
  const who = await people(u.map((x) => x.id));
  return {
    items: u
      .filter(
        (x) =>
          !R.independence({
            verifierId: x.id,
            auditorId: f.audit.auditorId,
            resolvedById: f.resolvedById,
            requestedById: actor.id,
            actionOwnerIds: owners,
          }),
      )
      .map((x) => ({ id: x.id, label: nameOf(who, x.id) })),
  };
}
async function actionOwners(findingId: string) {
  const acts = await prisma.correctiveAction.findMany({
    where: { description: { contains: findingId } },
    select: { assignedToId: true },
  });
  return acts.map((a) => a.assignedToId);
}
export async function request(
  actor: Actor,
  findingId: string,
  i: { verifierId: string; method: string },
) {
  may(WORK, actor, "Only quality or senior staff request verification.");
  const f = await prisma.auditFinding.findUnique({
    where: { id: findingId },
    include: { audit: true },
  });
  if (!f) fail(404, "Finding not found.");
  const bad = R.requestProblem({
    severity: f.severity,
    method: i.method,
    evidenceUrl: f.evidenceUrl,
    status: f.status,
  });
  if (bad) fail(400, bad);
  if (await prisma.b7ClosureVerification.findFirst({ where: { findingId, status: "requested" } }))
    fail(409, "A verification is already waiting for this finding.");
  const ind = R.independence({
    verifierId: i.verifierId,
    auditorId: f.audit.auditorId,
    resolvedById: f.resolvedById,
    requestedById: actor.id,
    actionOwnerIds: await actionOwners(findingId),
  });
  if (ind) fail(400, ind);
  const v = await prisma.user.findFirst({
    where: { id: i.verifierId, isActive: true },
    select: { id: true },
  });
  if (!v) fail(404, "Choose a verifier from the list.");
  const row = await prisma.b7ClosureVerification.create({
    data: { findingId, requestedById: actor.id, verifierId: i.verifierId, method: i.method },
  });
  await notify(
    [i.verifierId],
    "Please verify an audit finding",
    `A ${f.severity} finding from “${f.audit.title}” needs your independent check.`,
  );
  await audit(actor, "ACV_REQUEST", "B7ClosureVerification", row.id, { findingId });
  return { id: row.id };
}
export async function complete(
  actor: Actor,
  id: string,
  i: { verdict: string; checked: string; note: string },
) {
  const v = await prisma.b7ClosureVerification.findUnique({ where: { id } });
  if (!v) fail(404, "Verification not found.");
  if (v.verifierId !== actor.id) fail(403, "Only the assigned verifier records the result.");
  if (v.status !== "requested") fail(409, "This verification is finished.");
  const f = await prisma.auditFinding.findUnique({
    where: { id: v.findingId },
    include: { audit: true },
  });
  if (!f) fail(404, "Finding not found.");
  const bad = R.completeProblem({ ...i, severity: f.severity });
  if (bad) fail(400, bad);
  await prisma.b7ClosureVerification.update({
    where: { id },
    data: {
      verdict: i.verdict,
      checked: i.checked.trim(),
      note: i.note.trim() || null,
      status: "done",
      verifiedAt: new Date(),
    },
  });
  if (i.verdict !== "verified") {
    await prisma.auditFinding.update({
      where: { id: f.id },
      data: { status: "open", resolvedAt: null, resolvedById: null },
    });
    await prisma.auditFinding
      .update({
        where: { id: f.id },
        data: { description: `${f.description}\n[${R.reopenNote(i.verdict)}]`.slice(0, 1900) },
      })
      .catch(() => null);
    await notify(
      [f.audit.auditorId, v.requestedById],
      "A finding was reopened",
      `Verification of a ${f.severity} finding in “${f.audit.title}”: ${R.reopenNote(i.verdict)}.`,
    );
  }
  await audit(actor, "ACV_DONE", "B7ClosureVerification", id, { verdict: i.verdict });
  return { verdict: i.verdict, reopened: i.verdict !== "verified" };
}
export async function closeAudit(actor: Actor, auditId: string) {
  may(WORK, actor, "Only quality or senior staff close an audit.");
  const a = await prisma.internalAudit.findUnique({
    where: { id: auditId },
    include: { findings: true },
  });
  if (!a) fail(404, "Audit not found.");
  if (a.status === "closed") fail(409, "This audit is already closed.");
  const vs = await prisma.b7ClosureVerification.findMany({
    where: { findingId: { in: a.findings.map((f) => f.id) }, status: "done" },
    orderBy: { requestedAt: "desc" },
  });
  const c = R.closure(
    a.findings.map((f) => ({
      id: f.id,
      status: f.status,
      latest: vs.find((v) => v.findingId === f.id)?.verdict ?? null,
    })),
  );
  if (!c.canClose)
    fail(
      409,
      a.findings.length
        ? `${c.waiting.length} finding(s) are not yet verified as fixed.`
        : "An audit with no findings recorded cannot be closed here.",
    );
  await prisma.internalAudit.update({ where: { id: auditId }, data: { status: "closed" } });
  await audit(actor, "ACV_CLOSE", "InternalAudit", auditId);
  return { closed: true };
}
export async function chase(actor: Actor) {
  may(WORK, actor, "Only quality or senior staff send reminders.");
  const now = new Date();
  const pend = await prisma.b7ClosureVerification.findMany({ where: { status: "requested" } });
  const fs = await prisma.auditFinding.findMany({
    where: { id: { in: pend.map((p) => p.findingId) } },
    select: { id: true, severity: true },
  });
  const late = pend.filter((p) =>
    R.overdue(fs.find((f) => f.id === p.findingId)?.severity ?? "minor", p.requestedAt, now),
  );
  await notify(
    late.map((l) => l.verifierId),
    "Verification is overdue",
    "An audit finding has waited too long for your verification.",
  );
  return { reminded: late.length };
}
