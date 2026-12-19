// A35 EXT015 — restricted data export: an examiner may download only four things — the paper, their sample, their discrepancy reports and their report — as CSV, with every identifying field stripped, spreadsheet-formula text neutralised, the live-appointment gate applied, at most 10 exports a day, and every export logged with its row count and a SHA-256 of the file so a leaked copy can be matched.
import { createHash } from "node:crypto";
import { prisma } from "./prisma.js";
import { csvSafe, exportProblem, stripIdentifying, watermarkLine } from "./a35-ext-rules.js";
import { requireGrant } from "./examiner-service.js";
import { getSample } from "./examiner-sample-service.js";
import { openPaperRestricted } from "./examiner-paper-access-service.js";
import { fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export const MAX_EXPORTS_PER_DAY = 10;
const toCsv = (rows: Record<string, unknown>[]) => {
  if (!rows.length) return "";
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return (
    [
      cols.join(","),
      ...rows.map((r) =>
        cols
          .map((c) =>
            csvSafe(typeof r[c] === "object" && r[c] !== null ? JSON.stringify(r[c]) : r[c]),
          )
          .join(","),
      ),
    ].join("\n") + "\n"
  );
};
export async function exportForExaminer(actor: Actor, scope: string, assessmentId: string) {
  if (actor.role !== "EXTERNAL_EXAMINER") fail(403, "Only external examiners use this export.");
  const since = new Date(Date.now() - 86_400_000);
  const used = await prisma.examinerAccessLog.count({
    where: { examinerUserId: actor.id, scope: "export", allowed: true, createdAt: { gte: since } },
  });
  if (used >= MAX_EXPORTS_PER_DAY)
    fail(429, `You have made ${MAX_EXPORTS_PER_DAY} exports today. Try again tomorrow.`);
  const { grant } = await requireGrant(actor, assessmentId);
  let rows: Record<string, unknown>[] = [];
  if (scope === "paper") {
    const p = await openPaperRestricted(actor, assessmentId);
    rows = p.questions.map(
      (q) => stripIdentifying(q as unknown as Record<string, unknown>) as Record<string, unknown>,
    );
  } else if (scope === "sample") {
    const s = await getSample(actor, assessmentId);
    rows = s.scripts
      .flatMap((sc) => sc.answers.map((a) => ({ code: sc.code, percent: sc.percent, ...a })))
      .map((r) => stripIdentifying(r) as Record<string, unknown>);
  } else if (scope === "discrepancies")
    rows = (
      await prisma.examinerDiscrepancy.findMany({
        where: { assessmentId, examinerUserId: actor.id },
        take: 1000,
      })
    ).map(
      (d) =>
        stripIdentifying({
          kind: d.kind,
          detail: d.detail,
          candidateCode: d.candidateCode,
          status: d.status,
          response: d.responseNote,
          reportedAt: d.createdAt,
        }) as Record<string, unknown>,
    );
  else if (scope === "report") {
    const r = await prisma.examinerReport.findUnique({ where: { assignmentId: grant.id } });
    rows = r
      ? [
          stripIdentifying({
            recommendation: r.recommendation,
            summary: r.summary,
            status: r.status,
            submittedAt: r.submittedAt,
          }) as Record<string, unknown>,
        ]
      : [];
  }
  const bad = exportProblem(scope, rows.length);
  if (bad) fail(400, bad);
  if (!rows.length) fail(409, "There is nothing to export for that.");
  const csv = watermarkLine(actor.id, new Date()) + "\n" + toCsv(rows);
  const hash = createHash("sha256").update(csv).digest("hex");
  await prisma.examinerAccessLog.create({
    data: {
      examinerUserId: actor.id,
      scope: "export",
      action: scope,
      allowed: true,
      detail: { assessmentId, rows: rows.length, sha256: hash } as object,
    },
  });
  return {
    filename: `examiner-${scope}-${new Date().toISOString().slice(0, 10)}.csv`,
    csv,
    rows: rows.length,
    sha256: hash,
    exportsLeftToday: MAX_EXPORTS_PER_DAY - used - 1,
  };
}
