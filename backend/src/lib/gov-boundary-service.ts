// B3 BRD-021 — check any text or figures against the aggregate-only boundary before they go near the board, and review past scans.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { fail, nameOf, people, type Actor } from "./gov-common.js";
import {
  contentProblem,
  scanPayload,
  SMALL_CELL_LIMIT,
  summarise,
  textProblem,
} from "./gov-aggregate-boundary-rules.js";

export async function checkDraft(
  actor: Actor,
  i: { title?: string; summary?: string; content?: unknown },
) {
  await assertBusinessRecordAccess(actor, "governance_registers");
  const shape = contentProblem(i.content);
  if (shape) fail(400, shape);
  const textIssues = [i.title, i.summary]
    .map((t) => (t ? textProblem(t) : null))
    .filter((x): x is string => !!x);
  const violations = scanPayload({
    title: i.title ?? "",
    summary: i.summary ?? "",
    content: i.content ?? null,
  });
  return {
    clean: violations.length === 0 && textIssues.length === 0,
    textIssues,
    violations,
    summary: summarise(violations),
    smallCellLimit: SMALL_CELL_LIMIT,
  };
}

export async function recentScans(actor: Actor, onlyProblems: boolean) {
  await assertBusinessRecordAccess(actor, "governance_registers");
  const rows = await prisma.govBoundaryScan.findMany({
    where: onlyProblems ? { clean: false } : {},
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const reports = await prisma.govInstitutionalReport.findMany({
    where: { id: { in: rows.filter((r) => r.subjectKind === "report").map((r) => r.subjectId) } },
    select: { id: true, title: true, version: true },
  });
  const title = new Map(reports.map((r) => [r.id, `${r.title} (version ${r.version})`]));
  const who = await people(rows.map((r) => r.scannedById));
  return rows.map((r) => ({
    id: r.id,
    subject: r.subjectKind === "report" ? (title.get(r.subjectId) ?? "Report") : "Board pack",
    clean: r.clean,
    problems: Array.isArray(r.violations) ? r.violations.length : 0,
    by: nameOf(who, r.scannedById),
    at: r.createdAt.toISOString(),
  }));
}
