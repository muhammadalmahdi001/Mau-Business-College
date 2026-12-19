// B3 HRM-026 — retention schedule, disposal proposals (two people), redaction, and disposal certificates.
import { createHash } from "node:crypto";
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./hr-common.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import {
  CLASSES,
  certificateNo,
  classInfo,
  cutoff,
  decideProblem,
  disposeProblem,
  policyProblem,
  proposalProblem,
} from "./hr-retention-rules.js";

const REDACTED = "Redacted under retention policy";
const REDACTED_EMAIL = "@disposed.invalid";
const HOLD_CLASSES: Record<string, string[]> = {
  recruitment_unsuccessful: ["recruitment_unsuccessful", "HrCandidate", "hr_recruitment"],
  grievance_closed: ["grievance_closed", "HrGrievance", "hr_grievance"],
};

const gate = (a: Actor, write = false) => assertBusinessRecordAccess(a, "hr_personnel", { write });

async function monthsFor(recordClass: string) {
  const info = classInfo(recordClass);
  if (!info) fail(404, "That record class does not exist.");
  const p = await prisma.hrRetentionPolicy.findUnique({ where: { recordClass } });
  return {
    months: p?.retainMonths ?? info.defaultMonths,
    basis: p?.basis ?? info.basis,
    custom: !!p,
  };
}

async function heldIds(recordClass: string, ids: string[]) {
  const classes = HOLD_CLASSES[recordClass] ?? [recordClass];
  const classWide = await prisma.legalHold.count({
    where: { recordClass: { in: classes }, releasedAt: null },
  });
  if (classWide > 0) return new Set(ids);
  const rows = await prisma.recordLegalHold.findMany({
    where: { recordClass: { in: classes }, recordId: { in: ids }, releasedAt: null },
    select: { recordId: true },
  });
  return new Set(rows.map((r) => r.recordId));
}

async function dueIds(recordClass: string, now = new Date()) {
  const { months } = await monthsFor(recordClass);
  const before = cutoff(now, months);
  if (recordClass === "recruitment_unsuccessful") {
    const rows = await prisma.hrCandidate.findMany({
      where: {
        stage: { in: ["rejected", "withdrawn"] },
        updatedAt: { lte: before },
        NOT: { email: { endsWith: REDACTED_EMAIL } },
      },
      select: { id: true },
      take: 1000,
    });
    return rows.map((r) => r.id);
  }
  const rows = await prisma.hrGrievance.findMany({
    where: {
      status: { in: ["resolved", "withdrawn"] },
      updatedAt: { lte: before },
      NOT: { summary: REDACTED },
    },
    select: { id: true },
    take: 1000,
  });
  return rows.map((r) => r.id);
}

export async function schedule(actor: Actor) {
  await gate(actor);
  const out = [];
  for (const c of CLASSES) {
    const m = await monthsFor(c.key);
    const due = await dueIds(c.key);
    const held = due.length ? await heldIds(c.key, due) : new Set<string>();
    const open = await prisma.hrDisposalProposal.count({
      where: { recordClass: c.key, status: { in: ["proposed", "approved"] } },
    });
    out.push({
      key: c.key,
      label: c.label,
      months: m.months,
      basis: m.basis,
      custom: m.custom,
      due: due.length,
      held: held.size,
      openProposals: open,
    });
  }
  return out;
}

export async function setPolicy(actor: Actor, recordClass: string, months: number, basis: string) {
  await gate(actor, true);
  if (!classInfo(recordClass)) fail(404, "That record class does not exist.");
  const problem = policyProblem(months, basis);
  if (problem) fail(400, problem);
  const row = await prisma.hrRetentionPolicy.upsert({
    where: { recordClass },
    update: { retainMonths: months, basis: basis.trim(), updatedById: actor.id },
    create: { recordClass, retainMonths: months, basis: basis.trim(), updatedById: actor.id },
  });
  await audit(actor, "RETENTION_POLICY_SET", "HrRetentionPolicy", row.id, { recordClass, months });
  return { ok: true };
}

export async function propose(actor: Actor, recordClass: string) {
  await gate(actor, true);
  const info = classInfo(recordClass);
  if (!info) fail(404, "That record class does not exist.");
  const exists = await prisma.hrDisposalProposal.findFirst({
    where: { recordClass, status: { in: ["proposed", "approved"] } },
  });
  if (exists) fail(409, "There is already an open disposal proposal for this class.");
  const due = await dueIds(recordClass);
  const held = await heldIds(recordClass, due);
  const ids = due.filter((i) => !held.has(i));
  const problem = proposalProblem(ids, new Set());
  if (problem) fail(409, problem);
  const { months } = await monthsFor(recordClass);
  const row = await prisma.hrDisposalProposal.create({
    data: {
      recordClass,
      recordIds: ids,
      recordCount: ids.length,
      summary: `${ids.length} ${info.label.toLowerCase()} older than ${months} months${held.size ? `; ${held.size} skipped for legal hold` : ""}.`,
      proposedById: actor.id,
    },
  });
  await audit(actor, "DISPOSAL_PROPOSED", "HrDisposalProposal", row.id, {
    recordClass,
    count: ids.length,
    skippedForHold: held.size,
  });
  const approvers = await prisma.user.findMany({
    where: { role: { in: ["PRINCIPAL", "DEPUTY_PRINCIPAL"] }, isActive: true },
    select: { id: true },
    take: 10,
  });
  await notify(
    approvers.map((u) => u.id),
    "Disposal awaiting approval",
    row.summary,
  );
  return { id: row.id, count: ids.length };
}

export async function proposals(actor: Actor) {
  await gate(actor);
  const rows = await prisma.hrDisposalProposal.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const who = await people(rows.flatMap((r) => [r.proposedById, r.decidedById, r.disposedById]));
  return rows.map((r) => ({
    id: r.id,
    recordClass: classInfo(r.recordClass)?.label ?? r.recordClass,
    count: r.recordCount,
    summary: r.summary,
    status: r.status,
    proposedBy: nameOf(who, r.proposedById),
    decidedBy: nameOf(who, r.decidedById),
    decisionNote: r.decisionNote,
    disposedBy: nameOf(who, r.disposedById),
    at: r.createdAt.toISOString(),
    disposedAt: r.disposedAt?.toISOString() ?? null,
  }));
}

export async function decide(
  actor: Actor,
  id: string,
  decision: "approve" | "reject",
  note: string,
) {
  await gate(actor, true);
  if (!["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"].includes(actor.role))
    fail(403, "Only the Principal or Deputy Principal approves disposal.");
  const row = await prisma.hrDisposalProposal.findUnique({ where: { id } });
  if (!row) fail(404, "Proposal not found.");
  const problem = decideProblem(row.status, row.proposedById, actor.id, decision, note);
  if (problem) fail(row.status !== "proposed" ? 409 : 400, problem);
  await prisma.hrDisposalProposal.update({
    where: { id },
    data: {
      status: decision === "approve" ? "approved" : "rejected",
      decidedById: actor.id,
      decidedAt: new Date(),
      decisionNote: note.trim() || null,
    },
  });
  await audit(
    actor,
    decision === "approve" ? "DISPOSAL_APPROVED" : "DISPOSAL_REJECTED",
    "HrDisposalProposal",
    id,
  );
  await notify(
    [row.proposedById],
    `Disposal ${decision === "approve" ? "approved" : "rejected"}`,
    note.trim() || row.summary,
  );
  return { ok: true };
}

export async function dispose(actor: Actor, id: string) {
  await gate(actor, true);
  const row = await prisma.hrDisposalProposal.findUnique({ where: { id } });
  if (!row) fail(404, "Proposal not found.");
  const problem = disposeProblem(row.status, row.proposedById, row.decidedById, actor.id);
  if (problem) fail(409, problem);
  const ids = (Array.isArray(row.recordIds) ? row.recordIds : []).map(String);
  const held = await heldIds(row.recordClass, ids);
  if (held.size)
    fail(409, `${held.size} record(s) have come under legal hold since approval. Propose again.`);
  const digest = createHash("sha256")
    .update(JSON.stringify([...ids].sort()))
    .digest("hex");
  const cert = await prisma.$transaction(async (tx) => {
    if (row.recordClass === "recruitment_unsuccessful") {
      for (const rid of ids)
        await tx.hrCandidate.update({
          where: { id: rid },
          data: {
            fullName: REDACTED,
            email: `${rid}${REDACTED_EMAIL}`,
            phone: null,
            source: null,
            rejectReason: null,
          },
        });
    } else {
      for (const rid of ids)
        await tx.hrGrievance.update({
          where: { id: rid },
          data: { summary: REDACTED, detail: REDACTED, outcome: null },
        });
    }
    const seq = (await tx.hrDisposalCertificate.count()) + 1;
    await tx.hrDisposalProposal.update({
      where: { id },
      data: { status: "disposed", disposedById: actor.id, disposedAt: new Date() },
    });
    return tx.hrDisposalCertificate.create({
      data: {
        proposalId: id,
        certificateNo: certificateNo(new Date(), seq),
        recordClass: row.recordClass,
        recordCount: ids.length,
        method: "redacted",
        digest,
        disposedById: actor.id,
        approvedById: row.decidedById as string,
      },
    });
  });
  await audit(actor, "DISPOSAL_CARRIED_OUT", "HrDisposalCertificate", cert.id, {
    recordClass: row.recordClass,
    count: ids.length,
    digest,
  });
  return { certificateNo: cert.certificateNo, count: ids.length };
}

export async function certificates(actor: Actor) {
  await gate(actor);
  const rows = await prisma.hrDisposalCertificate.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const who = await people(rows.flatMap((r) => [r.disposedById, r.approvedById]));
  return rows.map((r) => ({
    id: r.id,
    certificateNo: r.certificateNo,
    recordClass: classInfo(r.recordClass)?.label ?? r.recordClass,
    count: r.recordCount,
    method: r.method,
    digest: r.digest,
    disposedBy: nameOf(who, r.disposedById),
    approvedBy: nameOf(who, r.approvedById),
    at: r.createdAt.toISOString(),
  }));
}
