// A37 REG028 — security-test evidence. Penetration tests, vulnerability scans, restore tests and code reviews are recorded with what was tested, who did it, the date, counts of findings by severity,
// pass/fail and the report reference; a test with open critical or high findings cannot be recorded as passed. Each kind has a re-test date (pentest 12 months, scan 3 months, others 6, failed 30 days).
// The security acceptance runs (SEC060) are included automatically. The evidence summary reports current tests, failures, overdue re-tests and open findings, and can be linked to requirements.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { retestDue, testEvidence, testRecordProblem, type Findings } from "./a37-reg-rules.js";
import { mayRead, mayWrite } from "./reg-core-37.js";
export async function record(
  actor: { id: string; role: string },
  t: {
    kind: string;
    area: string;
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
  const bad = testRecordProblem({ family: "security", ...t }, now);
  if (bad) return fail(400, bad);
  if (
    t.requirementIds?.length &&
    (await prisma.complianceRequirement.count({ where: { id: { in: t.requirementIds } } })) !==
      t.requirementIds.length
  )
    return fail(404, "One of the linked requirements was not found.");
  const row = await prisma.complianceTestRecord.create({
    data: {
      family: "security",
      kind: t.kind,
      area: t.area.trim(),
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
  await audit(actor.id, "SECURITY_TEST_RECORDED", "ComplianceTestRecord", row.id, {
    kind: t.kind,
    passed: t.passed,
  });
  return row;
}
export async function evidence(actor: { role: string }, now = new Date()) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const rs = await prisma.complianceTestRecord.findMany({
      where: { family: "security" },
      orderBy: { performedAt: "desc" },
      take: 500,
    }),
    acc = await prisma.acceptanceRun.findFirst({
      orderBy: { createdAt: "desc" },
      select: { verdict: true, createdAt: true },
    }),
    vulns = await prisma.vulnerabilityRecord.groupBy({
      by: ["severity"],
      where: { status: { in: ["open", "in_progress"] } },
      _count: { _all: true },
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
      "security",
    ),
    lastAcceptanceRun: acc,
    openVulnerabilities: Object.fromEntries(vulns.map((v) => [v.severity, v._count._all])),
    records: rs
      .slice(0, 50)
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        area: r.area,
        performedAt: r.performedAt,
        passed: r.passed,
        reportRef: r.reportRef,
        retestDue: r.retestDue,
      })),
  };
}
export async function overdue(actor: { role: string }, now = new Date()) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  return prisma.complianceTestRecord.findMany({
    where: { family: "security", retestDue: { lt: now } },
    orderBy: { retestDue: "asc" },
    take: 100,
  });
}
