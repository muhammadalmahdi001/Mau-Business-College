// A45 INT011 — evidence collection for authorised investigations: an item of evidence is added to a case only by someone with full access to it, must say who authorised its collection, and is chained to the previous item by hash so any later edit or removal is detectable.
import { prisma } from "./prisma.js";
import {
  evidenceProblem,
  evidenceHash,
  verifyEvidenceChain,
  EVIDENCE_KINDS,
  type EvidenceInput,
} from "./a45-int-rules.js";
import { fail, audit, openCase, CASE_STAFF, mustCaseStaff, type Actor } from "./a45-int-kit.js";

const rows = (caseId: string) =>
  prisma.a45IntEvidence.findMany({
    where: { caseId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 2000,
  });
export async function add(
  actor: Actor,
  caseId: string,
  i: {
    kind: string;
    title: string;
    description: string;
    sourceRef?: string | null;
    authorisationRef: string;
  },
) {
  const { c } = await openCase(actor, caseId, "full", "evidence.add");
  if (!(CASE_STAFF as readonly string[]).includes(actor.role) && c.assignedToId !== actor.id)
    fail(403, "Only the assigned reviewer or case staff can add evidence.");
  if (c.status === "dismissed") fail(409, "This case is closed.");
  const bad = evidenceProblem(i);
  if (bad) fail(400, bad);
  const last = (await rows(caseId)).pop();
  const createdAt = new Date();
  const input: EvidenceInput = {
    caseId,
    kind: i.kind,
    title: i.title.trim(),
    description: i.description.trim(),
    sourceRef: i.sourceRef ?? null,
    authorisationRef: i.authorisationRef.trim(),
    collectedById: actor.id,
  };
  const row = await prisma.a45IntEvidence.create({
    data: {
      ...input,
      sourceRef: input.sourceRef,
      createdAt,
      prevHash: last?.contentHash ?? null,
      contentHash: evidenceHash(last?.contentHash ?? null, { ...input, createdAt }),
    },
  });
  await prisma.integrityCaseEvent.create({
    data: {
      caseId,
      actorId: actor.id,
      action: "evidence_added",
      note: `${i.kind}: ${input.title}`,
    },
  });
  await audit(actor.id, "int.evidence.add", "A45IntEvidence", row.id, { caseId, kind: i.kind });
  return row;
}
export async function list(actor: Actor, caseId: string) {
  await openCase(actor, caseId, "full", "evidence.list");
  return rows(caseId);
}
export async function verify(actor: Actor, caseId: string) {
  await openCase(actor, caseId, "full", "evidence.verify");
  const r = await rows(caseId);
  return {
    items: r.length,
    ...verifyEvidenceChain(r.map((x) => ({ ...x, sourceRef: x.sourceRef, prevHash: x.prevHash }))),
  };
}
export async function count(caseId: string) {
  return prisma.a45IntEvidence.count({ where: { caseId } });
}
export const kinds = () => EVIDENCE_KINDS;
export async function auditAll(actor: Actor) {
  mustCaseStaff(actor);
  const ids = await prisma.a45IntEvidence.findMany({
    distinct: ["caseId"],
    select: { caseId: true },
    take: 2000,
  });
  const bad = [];
  for (const { caseId } of ids) {
    const v = verifyEvidenceChain(
      (await rows(caseId)).map((x) => ({ ...x, sourceRef: x.sourceRef })),
    );
    if (!v.ok) bad.push({ caseId, ...v });
  }
  return { casesChecked: ids.length, broken: bad };
}
