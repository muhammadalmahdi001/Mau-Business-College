// A37 DATA021 — approval workflow for sensitive imports. With the switch `data.requireImportApproval` on, an upload of grades, results, staff or bulk user updates
// is NOT written when the uploader submits it: the validated file is staged against its session and a different approver (super admin, principal, registrar or
// ICT administrator) must approve. The commit then runs from the staged copy, so the approved file is the one that is written. Default off = old behaviour.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole, settingOn } from "./a35-kit.js";
import {
  approvalDecisionProblem,
  commitApprovalProblem,
  IMPORT_APPROVERS,
  isSensitive,
  type Approval,
} from "./a37-data-rules.js";
export const SWITCH = "data.requireImportApproval";
export const needsApproval = async (entity: string) =>
  isSensitive(entity) && (await settingOn(SWITCH));
/** Park a validated upload for approval; returns the session id the approver and the uploader use. */
export async function stage(
  actor: { id: string; role: string },
  s: {
    entity: string;
    fileName: string;
    csvText: string;
    mapping: unknown;
    totalRows: number;
    headers: string[];
  },
) {
  const session = await prisma.dataImportSession.create({
    data: {
      importType: s.entity,
      fileName: s.fileName.slice(0, 255),
      importedBy: actor.id,
      totalRows: s.totalRows,
      status: "awaiting_approval",
    },
  });
  await prisma.importSessionMeta.create({
    data: {
      sessionId: session.id,
      entity: s.entity,
      sensitive: true,
      approvalStatus: "pending",
      requestedById: actor.id,
      stagedCsv: s.csvText,
      stagedMapping: (s.mapping ?? {}) as never,
      headers: s.headers as never,
      createdIds: [],
      failedRows: [],
      status: "staged",
    },
  });
  for (const role of IMPORT_APPROVERS)
    for (const u of await activeUsersWithRole(role, 3))
      if (u !== actor.id)
        await notify(
          u,
          "Import waiting for approval",
          `A ${s.entity} import (${s.totalRows} rows) needs a second person's approval before it is written.`,
        );
  await audit(actor.id, "DATA_IMPORT_STAGED", "DataImportSession", session.id, {
    entity: s.entity,
    rows: s.totalRows,
  });
  return {
    sessionId: session.id,
    approvalRequired: true,
    message:
      "This import changes grades or accounts, so a second person must approve it before anything is written.",
  };
}
export async function decide(
  actor: { id: string; role: string },
  sessionId: string,
  approve: boolean,
  note: string,
  now = new Date(),
) {
  const m =
    (await prisma.importSessionMeta.findUnique({ where: { sessionId } })) ??
    fail(404, "Import not found.");
  const a: Approval = {
    status: m.approvalStatus as Approval["status"],
    requestedById: m.requestedById,
  };
  const bad = approvalDecisionProblem(a, actor.id, actor.role, approve, note);
  if (bad) return fail(bad.startsWith("Only") ? 403 : 400, bad);
  await prisma.importSessionMeta.update({
    where: { sessionId },
    data: {
      approvalStatus: approve ? "approved" : "rejected",
      approvedById: actor.id,
      approvedAt: now,
      decisionNote: note.trim() || null,
      ...(approve ? {} : { status: "rejected", stagedCsv: null }),
    },
  });
  if (!approve)
    await prisma.dataImportSession.update({
      where: { id: sessionId },
      data: { status: "failed", completedAt: now },
    });
  await notify(
    m.requestedById,
    approve ? "Import approved" : "Import rejected",
    approve ? "You can now run the import." : `Reason: ${note.trim()}`,
  );
  await audit(
    actor.id,
    approve ? "DATA_IMPORT_APPROVED" : "DATA_IMPORT_REJECTED",
    "DataImportSession",
    sessionId,
    { entity: m.entity },
  );
  return { sessionId, approvalStatus: approve ? "approved" : "rejected" };
}
/** The staged file for an approved import, or the reason it cannot run. Only the uploader runs it. */
export async function releaseStaged(actor: { id: string }, sessionId: string) {
  const m =
    (await prisma.importSessionMeta.findUnique({ where: { sessionId } })) ??
    fail(404, "Import not found.");
  if (m.requestedById !== actor.id)
    return fail(403, "Only the person who uploaded the file can run it.");
  const bad = commitApprovalProblem(true, {
    status: m.approvalStatus as Approval["status"],
    requestedById: m.requestedById,
  });
  if (bad) return fail(409, bad);
  if (m.status !== "staged" || !m.stagedCsv) return fail(409, "This import has already been run.");
  return {
    entity: m.entity,
    csvText: m.stagedCsv,
    mapping: m.stagedMapping as Record<string, string | null>,
    approvedById: m.approvedById!,
    approvedAt: m.approvedAt!,
  };
}
export async function pending(actor: { role: string }) {
  if (!IMPORT_APPROVERS.includes(actor.role)) return fail(403, "Only approvers can see the queue.");
  return await prisma.importSessionMeta.findMany({
    where: { approvalStatus: "pending" },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: { sessionId: true, entity: true, requestedById: true, createdAt: true },
  });
}
export const mine = (actor: { id: string }) =>
  prisma.importSessionMeta.findMany({
    where: { requestedById: actor.id, status: { in: ["staged", "rejected"] } },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      sessionId: true,
      entity: true,
      approvalStatus: true,
      decisionNote: true,
      createdAt: true,
    },
  });
