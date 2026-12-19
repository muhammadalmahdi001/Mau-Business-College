// A37 REG029 — accessibility-test evidence. Accessibility checks (automated scans, manual audits, screen-reader, keyboard-only and colour-contrast tests) are recorded against a named area and a standard
// such as "WCAG 2.1 AA", with finding counts, pass/fail and the report reference. The coverage view compares what has passed with the pages learners actually depend on (sign-in, dashboard, course page,
// assignment submission, quiz, support, forms) and lists what has never been tested. Re-tests fall due after 6 months (30 days after a failure).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  accessibilityCoverage,
  retestDue,
  testEvidence,
  testRecordProblem,
  type Findings,
} from "./a37-reg-rules.js";
import { mayRead, mayWrite } from "./reg-core-37.js";
export async function record(
  actor: { id: string; role: string },
  t: {
    kind: string;
    area: string;
    standard: string;
    performedBy: string;
    performedAt: Date;
    findings: Findings;
    passed: boolean;
    reportRef: string;
    requirementIds?: string[];
  },
  now = new Date(),
) {
  if (!mayWrite(actor.role) && !["ICT_ADMIN", "AUDITOR"].includes(actor.role))
    return fail(403, "Not allowed.");
  const bad = testRecordProblem({ family: "accessibility", ...t }, now);
  if (bad) return fail(400, bad);
  if (
    t.requirementIds?.length &&
    (await prisma.complianceRequirement.count({ where: { id: { in: t.requirementIds } } })) !==
      t.requirementIds.length
  )
    return fail(404, "One of the linked requirements was not found.");
  const row = await prisma.complianceTestRecord.create({
    data: {
      family: "accessibility",
      kind: t.kind,
      area: t.area.trim(),
      standard: t.standard,
      performedBy: t.performedBy.trim(),
      performedAt: t.performedAt,
      findings: t.findings as never,
      passed: t.passed,
      reportRef: t.reportRef.trim(),
      retestDue: retestDue({ performedAt: t.performedAt, kind: t.kind, passed: t.passed }),
      requirementIds: (t.requirementIds ?? []) as never,
      recordedById: actor.id,
    },
  });
  await audit(actor.id, "ACCESSIBILITY_TEST_RECORDED", "ComplianceTestRecord", row.id, {
    kind: t.kind,
    area: t.area,
    passed: t.passed,
  });
  return row;
}
export async function evidence(actor: { role: string }, now = new Date()) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const rs = await prisma.complianceTestRecord.findMany({
    where: { family: "accessibility" },
    orderBy: { performedAt: "desc" },
    take: 500,
  });
  return {
    ...testEvidence(
      rs.map((r) => ({
        family: r.family,
        kind: r.kind,
        area: r.area,
        performedAt: r.performedAt,
        findings: r.findings as unknown as Findings,
        passed: r.passed,
      })),
      now,
      "accessibility",
    ),
    coverage: accessibilityCoverage(rs.map((r) => ({ area: r.area, passed: r.passed }))),
    standards: [...new Set(rs.map((r) => r.standard).filter(Boolean))],
    records: rs
      .slice(0, 50)
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        area: r.area,
        standard: r.standard,
        performedAt: r.performedAt,
        passed: r.passed,
        reportRef: r.reportRef,
        retestDue: r.retestDue,
      })),
  };
}
