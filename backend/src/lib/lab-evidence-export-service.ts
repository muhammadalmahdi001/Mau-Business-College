// A37 SIM009 — simulation evidence export. Produces a portfolio / moderation package for one learner and one unit: every lab activity (start, steps, completion) and every assessment result with its
// review state, competency, feedback and the lab's own content hash, in a versioned JSON document (or CSV) with a SHA-256 of the whole document so a moderator can verify it was not edited.
// Learners may export only their own approved evidence; trainers only for units they teach; admins and QA for any. Each export is logged (SIM020) and recorded with its hash.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { evidenceCsv, evidenceDoc, evidenceHash, exportProblem } from "./a37-sim-rules.js";
import { record } from "./lab-access-audit-service.js";
const WIDE = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR", "PRINCIPAL"];
export async function exportEvidence(
  actor: { id: string; role: string },
  studentId: string,
  unitId: string,
  format: "json" | "csv" = "json",
  ip?: string | null,
  now = new Date(),
) {
  const st =
      (await prisma.student.findUnique({
        where: { id: studentId },
        select: { id: true, userId: true, fullName: true, studentNumber: true },
      })) ?? fail(404, "Learner not found."),
    unit =
      (await prisma.unit.findUnique({
        where: { id: unitId },
        select: { code: true, title: true },
      })) ?? fail(404, "Unit not found.");
  const own = st.userId === actor.id;
  if (!own && !WIDE.includes(actor.role)) {
    if (actor.role !== "TRAINER") return fail(403, "Not allowed.");
    const teaches = await prisma.course.findFirst({
      where: { unitId, trainer: { userId: actor.id } },
      select: { id: true },
    });
    if (!teaches) return fail(403, "You can only export evidence for units you teach.");
  }
  const acts = await prisma.virtualLabActivity.findMany({
      where: { studentId, unitId },
      orderBy: { occurredAt: "asc" },
      take: 5000,
    }),
    res = await prisma.virtualLabAssessmentResult.findMany({
      where: { studentId, unitId },
      orderBy: { decidedAt: "asc" },
      take: 500,
    });
  const bad = exportProblem({
    activities: acts.length,
    results: res.length,
    actorRole: actor.role === "STUDENT" ? "STUDENT" : actor.role,
    ownRecord: own,
    approvedOnly: actor.role === "STUDENT",
    pending: res.filter((r) => r.status === "PENDING_APPROVAL").length,
  });
  if (bad) return fail(own || WIDE.includes(actor.role) ? 409 : 403, bad);
  const shown = actor.role === "STUDENT" ? res.filter((r) => r.status !== "REJECTED") : res;
  const doc = evidenceDoc(
    { name: st.fullName, number: st.studentNumber },
    unit,
    {
      activities: acts.map((a) => ({
        type: a.activityType,
        occurredAt: a.occurredAt,
        summary: a.summary,
      })),
      results: shown.map((r) => ({
        id: r.id,
        outcome: r.outcome,
        status: r.status,
        decidedAt: r.decidedAt,
        competencyCode: r.competencyCode,
        feedback: r.feedback,
        evidenceContentHash: r.evidenceContentHash,
      })),
    },
    now,
  );
  const hash = evidenceHash(doc);
  await prisma.labEvidenceExport.create({
    data: {
      studentId,
      unitId,
      exportedById: actor.id,
      format,
      contentHash: hash,
      activities: acts.length,
      results: shown.length,
    },
  });
  await record({
    userId: actor.id,
    role: actor.role,
    action: "export_evidence",
    unitId,
    studentId,
    ref: hash.slice(0, 16),
    ip,
  });
  return format === "csv"
    ? {
        filename: `lab-evidence-${st.studentNumber}-${unit.code}.csv`,
        contentType: "text/csv",
        body: evidenceCsv(doc),
        sha256: hash,
      }
    : {
        filename: `lab-evidence-${st.studentNumber}-${unit.code}.json`,
        contentType: "application/json",
        document: doc,
        sha256: hash,
      };
}
export const history = async (actor: { role: string }, studentId: string) =>
  [...WIDE, "TRAINER"].includes(actor.role)
    ? prisma.labEvidenceExport.findMany({
        where: { studentId },
        orderBy: { createdAt: "desc" },
        take: 50,
      })
    : fail(403, "Not allowed.");
export async function verify(doc: object, sha256: string) {
  return { matches: evidenceHash(doc) === sha256 };
}
