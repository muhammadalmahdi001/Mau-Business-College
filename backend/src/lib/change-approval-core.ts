// A34 QA027/028/029 — the shared engine behind curriculum, assessment and course-revision change approvals: request → ordered role steps (two-person rule) → approved → used exactly once by the change itself (gate()).
import { prisma } from "./prisma.js";
import {
  afterDecision,
  approvalCovers,
  changeRequestProblem,
  changedFields,
  SETTING_KEY,
  stepDecisionProblem,
  stepsFrom,
  type ChangeSubject,
} from "./a34-qa-rules.js";
import { audit, fail, notify } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function requireApproval(subject: ChangeSubject): Promise<boolean> {
  const row = await prisma.systemSetting
    .findUnique({ where: { key: SETTING_KEY(subject) } })
    .catch(() => null);
  return row?.value === true || (typeof row?.value === "string" && row.value === "true");
}
export async function setRequirement(subject: ChangeSubject, on: boolean, actor: Actor) {
  await prisma.systemSetting.upsert({
    where: { key: SETTING_KEY(subject) },
    create: { key: SETTING_KEY(subject), value: on as unknown as object, updatedById: actor.id },
    update: { value: on as unknown as object, updatedById: actor.id },
  });
  await audit(actor.id, "QA_CHANGE_APPROVAL_REQUIREMENT", "SystemSetting", SETTING_KEY(subject), {
    on,
  });
  return { subject, required: on };
}
export async function requestChange(
  subject: ChangeSubject,
  subjectId: string,
  input: { title: string; summary: string; proposal: Record<string, unknown>; steps?: unknown },
  actor: Actor,
) {
  const fields = Object.keys(input.proposal);
  const bad = changeRequestProblem({
    subjectType: subject,
    fields,
    title: input.title,
    summary: input.summary,
    proposal: input.proposal,
  });
  if (bad) fail(400, bad);
  if (
    await prisma.changeApproval.findFirst({
      where: { subjectType: subject, subjectId, status: "pending" },
      select: { id: true },
    })
  )
    fail(409, "A change to this item is already waiting for approval.");
  const steps = stepsFrom(input.steps, subject);
  const row = await prisma.changeApproval.create({
    data: {
      subjectType: subject,
      subjectId,
      title: input.title.trim(),
      summary: input.summary.trim(),
      proposal: input.proposal as object,
      requestedById: actor.id,
      steps: steps as unknown as object,
    },
  });
  const first = await prisma.user.findMany({
    where: { role: steps[0] as never, NOT: { id: actor.id } },
    select: { id: true },
    take: 20,
  });
  for (const u of first)
    await notify(
      u.id,
      `Change to approve: ${row.title}`,
      `${subject} change, step 1 of ${steps.length}`,
    );
  await audit(actor.id, "QA_CHANGE_REQUESTED", "ChangeApproval", row.id, {
    subject,
    subjectId,
    fields,
  });
  return row;
}
export async function decideChange(
  approvalId: string,
  outcome: string,
  note: string | null,
  actor: Actor,
  subject?: ChangeSubject,
) {
  const a = await prisma.changeApproval.findUnique({ where: { id: approvalId } });
  if (!a || (subject && a.subjectType !== subject)) return fail(404, "Change request not found.");
  const steps = a.steps as string[];
  const prior = (
    await prisma.changeApprovalDecision.findMany({
      where: { approvalId },
      select: { deciderId: true },
    })
  ).map((d) => d.deciderId);
  const bad = stepDecisionProblem({
    steps,
    currentStep: a.currentStep,
    status: a.status,
    requestedById: a.requestedById,
    deciderId: actor.id,
    deciderRole: actor.role,
    priorDeciders: prior,
    outcome,
    note,
  });
  if (bad) fail(409, bad);
  const next = afterDecision(steps, a.currentStep, outcome);
  await prisma.$transaction([
    prisma.changeApprovalDecision.create({
      data: {
        approvalId,
        stepNo: a.currentStep,
        role: steps[a.currentStep - 1],
        deciderId: actor.id,
        outcome,
        note: note?.trim() || null,
      },
    }),
    prisma.changeApproval.update({
      where: { id: approvalId },
      data: {
        status: next.status,
        currentStep: next.currentStep,
        ...(next.status !== "pending" ? { decidedAt: new Date() } : {}),
      },
    }),
  ]);
  if (next.status === "pending") {
    for (const u of await prisma.user.findMany({
      where: { role: steps[next.currentStep - 1] as never, NOT: { id: actor.id } },
      select: { id: true },
      take: 20,
    }))
      await notify(
        u.id,
        `Change to approve: ${a.title}`,
        `Step ${next.currentStep} of ${steps.length}`,
      );
  } else
    await notify(
      a.requestedById,
      `Change ${next.status}: ${a.title}`,
      note?.trim() || (next.status === "approved" ? "You can now apply it." : ""),
    );
  await audit(actor.id, "QA_CHANGE_DECIDED", "ChangeApproval", approvalId, {
    step: a.currentStep,
    outcome,
  });
  return prisma.changeApproval.findUnique({ where: { id: approvalId } });
}
export async function cancelChange(approvalId: string, actor: Actor, subject?: ChangeSubject) {
  const a = await prisma.changeApproval.findUnique({ where: { id: approvalId } });
  if (!a || (subject && a.subjectType !== subject)) return fail(404, "Change request not found.");
  if (
    a.requestedById !== actor.id &&
    !["SUPER_ADMIN", "QA_OFFICER", "PRINCIPAL"].includes(actor.role)
  )
    fail(403, "Only the requester or a QA officer can cancel it.");
  if (a.status !== "pending") fail(409, "Only a pending request can be cancelled.");
  await prisma.changeApproval.update({
    where: { id: approvalId },
    data: { status: "cancelled", decidedAt: new Date() },
  });
  await audit(actor.id, "QA_CHANGE_CANCELLED", "ChangeApproval", approvalId);
  return { cancelled: true };
}
export async function listChanges(
  subject: ChangeSubject,
  filter: { subjectId?: string; status?: string },
) {
  const rows = await prisma.changeApproval.findMany({
    where: {
      subjectType: subject,
      ...(filter.subjectId ? { subjectId: filter.subjectId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const decisions = await prisma.changeApprovalDecision.findMany({
    where: { approvalId: { in: rows.map((r) => r.id) } },
    orderBy: { stepNo: "asc" },
  });
  return rows.map((r) => ({ ...r, decisions: decisions.filter((d) => d.approvalId === r.id) }));
}
export async function waitingForMe(actor: Actor, subject?: ChangeSubject) {
  const rows = await prisma.changeApproval.findMany({
    where: {
      status: "pending",
      ...(subject ? { subjectType: subject } : {}),
      NOT: { requestedById: actor.id },
    },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const mine: typeof rows = [];
  for (const r of rows) {
    const steps = r.steps as string[];
    if (steps[r.currentStep - 1] !== actor.role && actor.role !== "SUPER_ADMIN") continue;
    if (
      await prisma.changeApprovalDecision.count({
        where: { approvalId: r.id, deciderId: actor.id },
      })
    )
      continue;
    mine.push(r);
  }
  return mine;
}
/** The enforcement point used by the code that actually makes the change. Returns the approval id to consume, or null when no approval is needed; throws 409 when one is needed and missing/insufficient. */
export async function gate(
  subject: ChangeSubject,
  subjectId: string,
  current: Record<string, unknown>,
  patch: Record<string, unknown>,
  approvalId: string | undefined | null,
): Promise<string | null> {
  if (!(await requireApproval(subject))) return null;
  const fields = changedFields(current, patch);
  if (!fields.length) return null;
  if (!approvalId)
    return fail(
      409,
      `Changing ${fields.join(", ")} needs an approved change request. Request one first, then pass its id as changeApprovalId.`,
    );
  const a = await prisma.changeApproval.findUnique({ where: { id: approvalId } });
  if (!a) return fail(404, "Change request not found.");
  const bad = approvalCovers(
    { ...a, proposal: a.proposal as Record<string, unknown> },
    { subjectType: subject, subjectId, fields },
    new Date(),
  );
  if (bad) fail(409, bad);
  return a.id;
}
export async function consume(approvalId: string | null, actor: Actor) {
  if (approvalId) {
    await prisma.changeApproval.update({
      where: { id: approvalId },
      data: { appliedAt: new Date(), appliedById: actor.id },
    });
    await audit(actor.id, "QA_CHANGE_APPLIED", "ChangeApproval", approvalId);
  }
}
