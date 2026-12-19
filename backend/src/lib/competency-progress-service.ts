// A33 CBA014 — partial competency tracking: progress element by element (CompetencyElement); the summary says not started / partial / complete.
import { prisma } from "./prisma.js";
import { progressProblem, progressSummary } from "./a33-cba-rules.js";
import { audit, fail } from "./a33-kit.js";

export async function setElementProgress(
  input: {
    studentId: string;
    competencyId: string;
    elementId: string;
    status: string;
    evidenceId?: string | null;
  },
  actor: { id: string; role: string },
) {
  const el = await prisma.competencyElement.findUnique({ where: { id: input.elementId } });
  if (!el || el.competencyId !== input.competencyId)
    return fail(404, "That element is not part of this competency.");
  let hasEvidence = false;
  if (input.evidenceId) {
    const e = await prisma.competencyEvidence.findUnique({
      where: { id: input.evidenceId },
      select: { status: true, studentId: true, competencyId: true },
    });
    if (!e || e.studentId !== input.studentId || e.competencyId !== input.competencyId)
      fail(400, "That evidence does not belong to this candidate and competency.");
    hasEvidence = e!.status === "accepted";
  }
  const bad = progressProblem({ status: input.status, hasEvidence });
  if (bad) fail(400, bad);
  const data = {
    status: input.status,
    evidenceId: input.evidenceId ?? null,
    assessedById: actor.id,
    achievedAt: input.status === "achieved" ? new Date() : null,
  };
  const row = await prisma.competencyElementProgress.upsert({
    where: { studentId_elementId: { studentId: input.studentId, elementId: input.elementId } },
    create: {
      studentId: input.studentId,
      competencyId: input.competencyId,
      elementId: input.elementId,
      ...data,
    },
    update: data,
  });
  await audit(actor.id, "COMPETENCY_ELEMENT_PROGRESS", "CompetencyElementProgress", row.id, {
    status: input.status,
  });
  return row;
}
export async function competencyProgress(studentId: string, competencyId: string) {
  const [els, rows] = await Promise.all([
    prisma.competencyElement.findMany({ where: { competencyId }, orderBy: { position: "asc" } }),
    prisma.competencyElementProgress.findMany({ where: { studentId, competencyId } }),
  ]);
  const by = new Map(rows.map((r) => [r.elementId, r]));
  return {
    ...progressSummary(els, rows),
    elements: els.map((e) => ({
      id: e.id,
      text: e.text,
      status: by.get(e.id)?.status ?? "not_started",
      achievedAt: by.get(e.id)?.achievedAt ?? null,
    })),
  };
}
export async function myProgress(userId: string) {
  const st = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  if (!st) return [];
  const comps = [
    ...new Set(
      (
        await prisma.competencyElementProgress.findMany({
          where: { studentId: st.id },
          select: { competencyId: true },
        })
      ).map((r) => r.competencyId),
    ),
  ];
  return Promise.all(
    comps.map(async (c) => ({ competencyId: c, ...(await competencyProgress(st.id, c)) })),
  );
}
