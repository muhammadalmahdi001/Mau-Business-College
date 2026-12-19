// B3 BRD-011 — institutional reports go through draft, submit and a second person's approval before the board can read them.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import {
  assertAggregateOnly,
  scanPayload,
  summarise,
  textProblem,
} from "./gov-aggregate-boundary-rules.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import {
  boardVersion,
  categoryLabel,
  CATEGORIES,
  decisionProblem,
  draftProblem,
  isEditable,
  nextVersion,
  submitProblem,
  withdrawProblem,
  type Draft,
} from "./gov-report-register-rules.js";

const APPROVERS = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"];
const gate = (a: Actor, write = false) =>
  assertBusinessRecordAccess(a, "governance_registers", { write });
export const categories = () => CATEGORIES;

type Row = Awaited<ReturnType<typeof prisma.govInstitutionalReport.findMany>>[number];
async function shape(rows: Row[]) {
  const who = await people(rows.flatMap((r) => [r.createdById, r.submittedById, r.approvedById]));
  return rows.map((r) => ({
    id: r.id,
    rootId: r.rootId,
    version: r.version,
    title: r.title,
    category: r.category,
    categoryLabel: categoryLabel(r.category),
    period: r.period,
    summary: r.summary,
    fileUrl: r.fileUrl,
    hasFigures: !!r.content,
    status: r.status,
    createdBy: nameOf(who, r.createdById),
    submittedBy: nameOf(who, r.submittedById),
    approvedBy: nameOf(who, r.approvedById),
    decisionNote: r.decisionNote,
    withdrawnReason: r.withdrawnReason,
    submittedAt: r.submittedAt?.toISOString() ?? null,
    approvedAt: r.approvedAt?.toISOString() ?? null,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

function checkText(d: Draft) {
  const bad = draftProblem(d) ?? textProblem(d.title) ?? textProblem(d.summary);
  if (bad) fail(400, bad);
}

export async function create(actor: Actor, d: Draft & { content?: unknown }) {
  await gate(actor, true);
  checkText(d);
  const row = await prisma.govInstitutionalReport.create({
    data: {
      rootId: "pending",
      title: d.title.trim(),
      category: d.category,
      period: d.period.trim(),
      summary: d.summary.trim(),
      fileUrl: d.fileUrl?.trim() || null,
      content: (d.content as never) ?? undefined,
      createdById: actor.id,
    },
  });
  await prisma.govInstitutionalReport.update({ where: { id: row.id }, data: { rootId: row.id } });
  await audit(actor, "REPORT_DRAFTED", "GovInstitutionalReport", row.id, { category: d.category });
  return { id: row.id };
}

export async function edit(actor: Actor, id: string, d: Draft & { content?: unknown }) {
  await gate(actor, true);
  const r = await prisma.govInstitutionalReport.findUnique({ where: { id } });
  if (!r) fail(404, "Report not found.");
  if (!isEditable(r.status))
    fail(409, "Only a draft or rejected report can be edited. Start a new version instead.");
  checkText(d);
  await prisma.govInstitutionalReport.update({
    where: { id },
    data: {
      title: d.title.trim(),
      category: d.category,
      period: d.period.trim(),
      summary: d.summary.trim(),
      fileUrl: d.fileUrl?.trim() || null,
      content: (d.content as never) ?? undefined,
      status: "draft",
    },
  });
  await audit(actor, "REPORT_EDITED", "GovInstitutionalReport", id);
  return { ok: true };
}

export async function newVersion(actor: Actor, id: string) {
  await gate(actor, true);
  const r = await prisma.govInstitutionalReport.findUnique({ where: { id } });
  if (!r) fail(404, "Report not found.");
  const all = await prisma.govInstitutionalReport.findMany({
    where: { rootId: r.rootId },
    select: { id: true, version: true, status: true },
  });
  if (all.some((v) => v.status === "draft" || v.status === "submitted"))
    fail(409, "There is already a version in progress for this report.");
  const row = await prisma.govInstitutionalReport.create({
    data: {
      rootId: r.rootId,
      version: nextVersion(all),
      title: r.title,
      category: r.category,
      period: r.period,
      summary: r.summary,
      fileUrl: r.fileUrl,
      content: (r.content as never) ?? undefined,
      createdById: actor.id,
    },
  });
  await audit(actor, "REPORT_NEW_VERSION", "GovInstitutionalReport", row.id, { from: id });
  return { id: row.id };
}

export async function submit(actor: Actor, id: string) {
  await gate(actor, true);
  const r = await prisma.govInstitutionalReport.findUnique({ where: { id } });
  if (!r) fail(404, "Report not found.");
  const bad = submitProblem(r.status, !!r.fileUrl || !!r.content);
  if (bad) fail(409, bad);
  const violations = scanPayload({
    title: r.title,
    summary: r.summary,
    ...(r.content && typeof r.content === "object" ? { content: r.content } : {}),
  });
  await prisma.govBoundaryScan.create({
    data: {
      subjectKind: "report",
      subjectId: id,
      clean: violations.length === 0,
      violations: violations as never,
      scannedById: actor.id,
    },
  });
  assertAggregateOnly({ title: r.title, summary: r.summary, content: r.content });
  await prisma.govInstitutionalReport.update({
    where: { id },
    data: {
      status: "submitted",
      submittedById: actor.id,
      submittedAt: new Date(),
      decisionNote: null,
    },
  });
  const approvers = await prisma.user.findMany({
    where: { role: { in: APPROVERS as never[] }, isActive: true, id: { not: actor.id } },
    select: { id: true },
  });
  await notify(
    approvers.map((u) => u.id),
    "Report waiting for approval",
    `${r.title} (${r.period}).`,
  );
  await audit(actor, "REPORT_SUBMITTED", "GovInstitutionalReport", id);
  return { ok: true };
}

export async function decide(
  actor: Actor,
  id: string,
  decision: "approve" | "reject",
  note: string,
) {
  await gate(actor, true);
  if (!APPROVERS.includes(actor.role))
    fail(
      403,
      "Only the Principal, Deputy Principal or system administrator approves board reports.",
    );
  const r = await prisma.govInstitutionalReport.findUnique({ where: { id } });
  if (!r) fail(404, "Report not found.");
  const bad = decisionProblem(r.status, r.submittedById, actor.id, decision, note);
  if (bad) fail(r.status !== "submitted" ? 409 : 400, bad);
  await prisma.govInstitutionalReport.update({
    where: { id },
    data: {
      status: decision === "approve" ? "approved" : "rejected",
      approvedById: decision === "approve" ? actor.id : null,
      approvedAt: decision === "approve" ? new Date() : null,
      decisionNote: note.trim() || null,
    },
  });
  await notify(
    [r.submittedById, r.createdById],
    decision === "approve" ? "Report approved for the board" : "Report sent back",
    note.trim() || r.title,
  );
  if (decision === "approve") {
    const board = await prisma.user.findMany({
      where: { role: "BOARD_MEMBER", isActive: true },
      select: { id: true },
    });
    await notify(
      board.map((u) => u.id),
      "New report in the board library",
      `${r.title} (${r.period}).`,
    );
  }
  await audit(
    actor,
    decision === "approve" ? "REPORT_APPROVED" : "REPORT_REJECTED",
    "GovInstitutionalReport",
    id,
  );
  return { ok: true };
}

export async function withdraw(actor: Actor, id: string, reason: string) {
  await gate(actor, true);
  if (!APPROVERS.includes(actor.role))
    fail(
      403,
      "Only the Principal, Deputy Principal or system administrator withdraws a board report.",
    );
  const r = await prisma.govInstitutionalReport.findUnique({ where: { id } });
  if (!r) fail(404, "Report not found.");
  const bad = withdrawProblem(r.status, reason);
  if (bad) fail(409, bad);
  await prisma.govInstitutionalReport.update({
    where: { id },
    data: { status: "withdrawn", withdrawnReason: reason.trim() },
  });
  await audit(actor, "REPORT_WITHDRAWN", "GovInstitutionalReport", id, { reason: reason.trim() });
  return { ok: true };
}

export async function register(actor: Actor, status?: string) {
  await gate(actor);
  const rows = await prisma.govInstitutionalReport.findMany({
    where: status ? { status } : {},
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
  return shape(rows);
}

export async function versionsOf(actor: Actor, rootId: string) {
  await gate(actor);
  return shape(
    await prisma.govInstitutionalReport.findMany({
      where: { rootId },
      orderBy: { version: "desc" },
    }),
  );
}

/** What a board member sees: the latest approved version of each report, with figures. */
export async function boardLibrary(actor: Actor) {
  if (!["BOARD_MEMBER", ...APPROVERS].includes(actor.role)) await gate(actor);
  const approved = await prisma.govInstitutionalReport.findMany({
    where: { status: "approved" },
    orderBy: { approvedAt: "desc" },
    take: 300,
  });
  const byRoot = new Map<string, typeof approved>();
  for (const r of approved) byRoot.set(r.rootId, [...(byRoot.get(r.rootId) ?? []), r]);
  const latest = [...byRoot.values()]
    .map((vs) => boardVersion(vs))
    .filter((v): v is NonNullable<typeof v> => !!v)
    .map((v) => approved.find((r) => r.id === v.id)!);
  const out = await shape(latest);
  await audit(actor, "REPORT_LIBRARY_OPENED", "GovInstitutionalReport", "library", {
    count: out.length,
  });
  return out.map((r, i) => ({ ...r, figures: latest[i].content ?? null }));
}

export async function scanHistory(actor: Actor, id: string) {
  await gate(actor);
  const rows = await prisma.govBoundaryScan.findMany({
    where: { subjectKind: "report", subjectId: id },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  return rows.map((s) => ({
    id: s.id,
    clean: s.clean,
    violations: s.violations,
    at: s.createdAt.toISOString(),
    summary: summarise((s.violations as never) ?? []),
  }));
}
