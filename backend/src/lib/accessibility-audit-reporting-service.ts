// A42 ACC020 — accessibility audit reports. One report for QA and the principal: the latest WCAG run, assistive-technology coverage, reported issues and their fixes, missing media alternatives and the source-audit totals, downloadable as csv, pdf or xlsx.
import { prisma } from "./prisma.js";
import { sourceAudit, mustViewA11y, asTableOf, type Actor } from "./a42-kit.js";
import * as remediation from "./accessibility-remediation-tracking-service.js";
import * as at from "./assistive-technology-testing-service.js";
import * as gaps from "./media-alternatives-gap-service.js";
export async function report(actor: Actor, now = new Date()) {
  mustViewA11y(actor);
  const [run, issues, rem, cov, g] = await Promise.all([
    prisma.a11yConformanceRun.findFirst({ orderBy: { createdAt: "desc" } }),
    prisma.a11yIssueReport.groupBy({ by: ["status", "severity"], _count: { _all: true } }),
    remediation.summary(actor, now),
    at.coverage(actor, now),
    gaps.report(actor),
  ]);
  const src = (
    ["keyboard", "labels", "media", "tables", "notifications", "auth", "mobile", "alt"] as const
  ).map((k) => {
    const a = sourceAudit(k, { limit: 1 });
    return { check: k, available: a.available, findings: a.summary.findings, high: a.summary.high };
  });
  return {
    generatedAt: now,
    wcag: run
      ? {
          verdict: run.verdict,
          pass: run.passCount,
          fail: run.failCount,
          manual: run.manualCount,
          at: run.createdAt,
        }
      : null,
    issues: {
      open: issues
        .filter((i) => !["fixed", "wont_fix"].includes(i.status))
        .reduce((n, i) => n + i._count._all, 0),
      byStatusSeverity: issues.map((i) => ({
        status: i.status,
        severity: i.severity,
        count: i._count._all,
      })),
    },
    remediation: rem,
    assistiveTech: { untestedCombinations: cov.untestedCombinations, failing: cov.failing },
    mediaAlternatives: { lessonsChecked: g.lessonsChecked, withGaps: g.lessonsWithGaps },
    sourceChecks: src,
  };
}
export async function asTable(actor: Actor) {
  const r = await report(actor);
  const rows = [
    {
      area: "WCAG conformance run",
      result: r.wcag
        ? `${r.wcag.verdict} (${r.wcag.pass} pass, ${r.wcag.fail} fail, ${r.wcag.manual} manual)`
        : "No run yet",
    },
    { area: "Open reported issues", result: String(r.issues.open) },
    { area: "Remediation tasks overdue", result: String(r.remediation.overdue) },
    { area: "Remediation verified", result: `${r.remediation.verifiedPct}%` },
    {
      area: "Assistive-technology combinations never tested",
      result: String(r.assistiveTech.untestedCombinations),
    },
    {
      area: "Lessons missing media alternatives",
      result: `${r.mediaAlternatives.withGaps} of ${r.mediaAlternatives.lessonsChecked}`,
    },
    ...r.sourceChecks.map((s) => ({
      area: `Source check: ${s.check}`,
      result: s.available ? `${s.findings} finding(s), ${s.high} high` : "source not available",
    })),
  ];
  return asTableOf(
    "accessibility-audit",
    "Accessibility audit report",
    [
      { key: "area", label: "Area" },
      { key: "result", label: "Result" },
    ],
    rows,
    "Source checks read the code; they are not a substitute for testing with assistive technology.",
  );
}
