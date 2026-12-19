// B5 RIN-010 / RIN-011 — the inspector issues findings; the college drafts and the Principal submits an official response; the inspector accepts or returns it, then closes.
import { prisma } from "./prisma.js";
import { audit, fail, notify, nameOf, people, type Actor } from "./gov-common.js";
import * as R from "./b5-rin-rules.js";

export const INSPECTORS = ["REGULATORY_INSPECTOR"] as const;
export const COLLEGE = [...R.DRAFTERS] as const;
export const READERS = [...INSPECTORS, ...COLLEGE, "AUDITOR", "DEPUTY_PRINCIPAL"] as const;
const isIn = (l: readonly string[], r: string) => l.includes(r);
const mayRead = (a: Actor) => {
  if (!isIn(READERS, a.role)) fail(403, "Not available for your role.");
};
const mayIssue = (a: Actor) => {
  if (!isIn(INSPECTORS, a.role) && a.role !== "SUPER_ADMIN")
    fail(403, "Only a regulatory inspector can issue or judge findings.");
};

export async function options(actor: Actor) {
  mayRead(actor);
  return {
    areas: R.AREAS,
    severities: R.SEVERITIES,
    defaultDueDays: R.DEFAULT_DUE_DAYS,
    canIssue: isIn(INSPECTORS, actor.role) || actor.role === "SUPER_ADMIN",
    canDraft: isIn(R.DRAFTERS, actor.role),
    canSubmit: R.maySubmit(actor.role),
  };
}
const shapeResp = (r: any, who: Map<string, any>) => ({
  id: r.id,
  round: r.round,
  body: r.body,
  actionPlan: (r.actionPlan as { action: string; owner: string; due: string }[]) ?? [],
  state: r.state,
  draftedBy: nameOf(who, r.draftedById),
  submittedBy: nameOf(who, r.submittedById),
  submittedAt: r.submittedAt,
  inspectorNote: r.inspectorNote,
  decidedBy: nameOf(who, r.decidedById),
  decidedAt: r.decidedAt,
  createdAt: r.createdAt,
});
const shape = (f: any, who: Map<string, any>, now: Date) => ({
  id: f.id,
  code: f.code,
  inspectionRef: f.inspectionRef,
  area: f.area,
  standardRef: f.standardRef,
  title: f.title,
  description: f.description,
  severity: f.severity,
  status: f.status,
  responseDue: f.responseDue,
  clock: R.clock(f.status, f.responseDue, now),
  issuedBy: nameOf(who, f.issuedById),
  issuedAt: f.issuedAt,
  closedAt: f.closedAt,
  closeNote: f.closeNote,
});
export async function list(actor: Actor, scope: string) {
  mayRead(actor);
  const now = new Date();
  const status =
    scope === "college"
      ? { in: ["issued", "response_drafted", "returned"] }
      : scope === "inspector"
        ? { in: ["responded"] }
        : undefined;
  const rows = await prisma.inspectionFinding.findMany({
    where: status ? { status } : {},
    orderBy: [{ responseDue: "asc" }],
    take: 300,
  });
  const who = await people(rows.map((r) => r.issuedById));
  const items = rows.map((r) => shape(r, who, now));
  return {
    items,
    tally: {
      awaitingCollege: items.filter((i) =>
        ["issued", "response_drafted", "returned"].includes(i.status),
      ).length,
      overdue: items.filter((i) => i.clock.state === "overdue").length,
      awaitingInspector: items.filter((i) => i.status === "responded").length,
    },
  };
}
export async function detail(actor: Actor, id: string) {
  mayRead(actor);
  const f = await prisma.inspectionFinding.findUnique({
    where: { id },
    include: { responses: { orderBy: { round: "asc" } } },
  });
  if (!f) fail(404, "That finding does not exist.");
  const who = await people([
    f.issuedById,
    ...f.responses.flatMap((r) => [r.draftedById, r.submittedById, r.decidedById]),
  ]);
  return { ...shape(f, who, new Date()), responses: f.responses.map((r) => shapeResp(r, who)) };
}
export async function issue(
  actor: Actor,
  i: Omit<R.FindingInput, "responseDue"> & { responseDue?: Date | null },
) {
  mayIssue(actor);
  const now = new Date();
  const full = { ...i, responseDue: i.responseDue ?? R.dueDefault(i.severity, now) };
  const bad = R.findingProblem(full, now);
  if (bad) fail(400, bad);
  const n =
    (await prisma.inspectionFinding.count({
      where: { issuedAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) } },
    })) + 1;
  const f = await prisma.inspectionFinding.create({
    data: {
      code: R.findingCode(n, now),
      inspectionRef: i.inspectionRef.trim(),
      area: i.area,
      standardRef: i.standardRef?.trim() || null,
      title: i.title.trim(),
      description: i.description.trim(),
      severity: i.severity,
      responseDue: full.responseDue,
      issuedById: actor.id,
    },
  });
  await audit(actor, "INSPECTION_FINDING_ISSUED", "InspectionFinding", f.id, {
    code: f.code,
    severity: f.severity,
  });
  const staff = await prisma.user.findMany({
    where: { role: { in: ["PRINCIPAL", "QA_OFFICER"] }, isActive: true },
    select: { id: true },
    take: 20,
  });
  await notify(
    staff.map((s) => s.id),
    `Inspection finding ${f.code}`,
    `${f.title} — response due ${full.responseDue.toISOString().slice(0, 10)}.`,
  );
  return { id: f.id, code: f.code };
}
const parsePlan = (a: { action: string; owner: string; due: Date }[]) =>
  a.map((x) => ({ action: x.action.trim(), owner: x.owner.trim(), due: x.due.toISOString() }));
/** Saves the college's draft for the current round. Replaces the open draft if there is one. */
export async function saveDraft(actor: Actor, id: string, body: string, actions: R.Action[]) {
  if (!isIn(R.DRAFTERS, actor.role))
    fail(403, "Only QA, the Principal or the Deputy Principal can draft the official response.");
  const f = await prisma.inspectionFinding.findUnique({
    where: { id },
    include: { responses: { orderBy: { round: "desc" }, take: 1 } },
  });
  if (!f) fail(404, "That finding does not exist.");
  const last = f.responses[0];
  const resumable = f.status === "response_drafted" && last?.state === "draft";
  if (!resumable && !R.canMove(f.status, "response_drafted"))
    fail(409, `A ${f.status} finding cannot take a new draft.`);
  const bad = R.responseProblem({ severity: f.severity, body, actions }, new Date());
  if (bad) fail(400, bad);
  if (resumable)
    await prisma.inspectionResponse.update({
      where: { id: last.id },
      data: { body: body.trim(), actionPlan: parsePlan(actions), draftedById: actor.id },
    });
  else
    await prisma.$transaction([
      prisma.inspectionResponse.create({
        data: {
          findingId: id,
          round: (last?.round ?? 0) + 1,
          body: body.trim(),
          actionPlan: parsePlan(actions),
          draftedById: actor.id,
        },
      }),
      prisma.inspectionFinding.update({ where: { id }, data: { status: "response_drafted" } }),
    ]);
  await audit(actor, "INSPECTION_RESPONSE_DRAFTED", "InspectionFinding", id, {
    round: resumable ? last.round : (last?.round ?? 0) + 1,
  });
  return { ok: true };
}
export async function submitResponse(actor: Actor, id: string) {
  if (!R.maySubmit(actor.role))
    fail(403, "Only the Principal or Deputy Principal can submit the official response.");
  const f = await prisma.inspectionFinding.findUnique({
    where: { id },
    include: { responses: { orderBy: { round: "desc" }, take: 1 } },
  });
  if (!f) fail(404, "That finding does not exist.");
  const d = f.responses[0];
  if (f.status !== "response_drafted" || !d || d.state !== "draft")
    fail(409, "There is no draft waiting to be submitted.");
  const bad = R.responseProblem(
    {
      severity: f.severity,
      body: d.body,
      actions: ((d.actionPlan as { action: string; owner: string; due: string }[]) ?? []).map(
        (a) => ({ ...a, due: new Date(a.due) }),
      ),
    },
    new Date(Date.now() - 86_400_000),
  );
  if (bad) fail(409, bad);
  await prisma.$transaction([
    prisma.inspectionResponse.update({
      where: { id: d.id },
      data: { state: "submitted", submittedById: actor.id, submittedAt: new Date() },
    }),
    prisma.inspectionFinding.update({ where: { id }, data: { status: "responded" } }),
  ]);
  await audit(actor, "INSPECTION_RESPONSE_SUBMITTED", "InspectionFinding", id, { round: d.round });
  const ins = await prisma.user.findMany({
    where: { role: "REGULATORY_INSPECTOR", isActive: true },
    select: { id: true },
    take: 20,
  });
  await notify(
    ins.map((x) => x.id),
    `Official response to ${f.code}`,
    `The college has responded to "${f.title}".`,
  );
  return { ok: true };
}
export async function judge(actor: Actor, id: string, accept: boolean, note: string) {
  mayIssue(actor);
  const f = await prisma.inspectionFinding.findUnique({
    where: { id },
    include: { responses: { orderBy: { round: "desc" }, take: 1 } },
  });
  if (!f) fail(404, "That finding does not exist.");
  const d = f.responses[0];
  if (f.status !== "responded" || !d || d.state !== "submitted")
    fail(409, "There is no submitted response to judge.");
  if (!accept && note.trim().length < 20)
    fail(400, "Say what is missing, in at least 20 characters, so the college can fix it.");
  if (accept && note.trim().length < 5) fail(400, "Add a short note.");
  await prisma.$transaction([
    prisma.inspectionResponse.update({
      where: { id: d.id },
      data: {
        state: accept ? "accepted" : "returned",
        inspectorNote: note.trim(),
        decidedById: actor.id,
        decidedAt: new Date(),
      },
    }),
    prisma.inspectionFinding.update({
      where: { id },
      data: { status: accept ? "accepted" : "returned" },
    }),
  ]);
  await audit(
    actor,
    accept ? "INSPECTION_RESPONSE_ACCEPTED" : "INSPECTION_RESPONSE_RETURNED",
    "InspectionFinding",
    id,
    { round: d.round },
  );
  const staff = await prisma.user.findMany({
    where: { role: { in: ["PRINCIPAL", "QA_OFFICER"] }, isActive: true },
    select: { id: true },
    take: 20,
  });
  await notify(
    staff.map((s) => s.id),
    `Response to ${f.code} ${accept ? "accepted" : "returned"}`,
    note.trim(),
  );
  return { ok: true, status: accept ? "accepted" : "returned" };
}
export async function close(actor: Actor, id: string, note: string) {
  mayIssue(actor);
  const f = await prisma.inspectionFinding.findUnique({ where: { id } });
  if (!f) fail(404, "That finding does not exist.");
  if (!R.canMove(f.status, "closed"))
    fail(409, "Only a finding whose response was accepted can be closed.");
  if (note.trim().length < 10) fail(400, "Say how you confirmed it, in at least 10 characters.");
  await prisma.inspectionFinding.update({
    where: { id },
    data: { status: "closed", closedAt: new Date(), closeNote: note.trim() },
  });
  await audit(actor, "INSPECTION_FINDING_CLOSED", "InspectionFinding", id, {});
  return { ok: true };
}
