// A37 DATA009 — grade import inside the unified importer. Marks are NEVER written directly: rows are grouped per assessment and handed to the existing
// grade-import path (assessmentGate → lock check → validated preview → commit), so grade locks, results-approval state, enrolment checks, score ceilings and the
// "already graded" rule all apply exactly as for a trainer's own upload.
import { prisma } from "./prisma.js";
import { commitImport, previewImport } from "./grade-import-service.js";
import {
  type Actor,
  type CommitResult,
  type Importer,
  type Line,
  type Row,
  bad,
  emptyResult,
  lc,
  uniq,
} from "./import-kit-37.js";
export async function existing(rows: Row[]) {
  const out = new Map<number, string>();
  const found = new Set(
    (
      await prisma.assessment.findMany({
        where: { id: { in: uniq(rows.map((r) => r.assessmentId)) } },
        select: { id: true },
      })
    ).map((a) => a.id),
  );
  rows.forEach((r, i) => {
    if (r.assessmentId && !found.has(r.assessmentId)) out.set(i + 2, "Assessment not found");
  });
  return out;
}
const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export async function commit(actor: Actor, rows: Line[]): Promise<CommitResult> {
  const res = emptyResult();
  const groups = new Map<string, Line[]>();
  for (const x of rows) groups.set(x.r.assessmentId, [...(groups.get(x.r.assessmentId) ?? []), x]);
  for (const [assessmentId, list] of groups) {
    try {
      const csv = [
        "studentNumber,score,feedback",
        ...list.map((x) =>
          [x.r.studentNumber, x.r.score, x.r.feedback ?? ""].map(csvCell).join(","),
        ),
      ].join("\n");
      const pv = await previewImport(assessmentId, csv, actor); // refuses when the actor may not grade this assessment or grades are locked
      const failedLines = new Set<number>();
      for (const e of pv.errors) {
        const src = list[e.line - 2];
        if (src) {
          failedLines.add(e.line - 2);
          res.errors.push({ row: src.line, error: e.message, message: e.message });
        }
      }
      if (pv.okCount > 0) {
        await commitImport(pv.id, true, actor);
        res.createdIds.push({ type: "gradeBatch", id: pv.id });
        res.successRows += pv.okCount;
      }
    } catch (e) {
      for (const x of list) bad(res, x.line, e);
    }
  }
  return res;
}
export const gradeImporter: Importer = { existing, commit };
void lc;
