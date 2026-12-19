// A42 ACC026 — WCAG 2.1 AA conformance testing. A run executes the source checks that map to each success criterion, takes manual results from testers for the rest, and gives a verdict (conforms, partial, does not conform). Source checks cannot prove conformance, so criteria without an automatic check stay "manual" until a person records a result.
import { prisma } from "./prisma.js";
import { WCAG_CRITERIA, conformanceVerdict, criterionResult } from "./a42-acc-rules.js";
import {
  sourceAudit,
  sourceAvailable,
  sourceFile,
  fail,
  audit,
  mustManageA11y,
  mustViewA11y,
  type Actor,
} from "./a42-kit.js";
import * as contrast from "./colour-contrast-service.js";
import { semanticFindings } from "./a42-acc-rules.js";
import { walk, read } from "./ui-source-kit.js";
type Res = {
  id: string;
  name: string;
  result: "pass" | "fail" | "manual" | "not_run";
  findings: number;
  note: string;
};
function autoCount(kind: string): { high: number; any: number } | null {
  if (!sourceAvailable()) return null;
  switch (kind) {
    case "alt":
    case "keyboard":
    case "focus":
    case "labels":
    case "tables":
    case "media":
    case "motion":
    case "notifications":
    case "auth":
    case "mobile": {
      const a = sourceAudit(
        kind as never,
        { limit: 1 },
        kind === "focus" || kind === "motion" || kind === "mobile" ? [".tsx", ".css"] : [".tsx"],
      );
      return { high: a.summary.high, any: a.summary.findings };
    }
    case "contrast": {
      const c = contrast.opacityClasses();
      return { high: c?.failingUses ? 1 : 0, any: c?.failingUses ?? 0 };
    }
    case "skip": {
      const s =
        (sourceFile("components/PlatformChrome.tsx") ?? "") +
        (sourceFile("components/portal/PortalShell.tsx") ?? "");
      const ok = /skip/i.test(s) && /#main-content/.test(s);
      return { high: ok ? 0 : 1, any: ok ? 0 : 1 };
    }
    case "lang": {
      const ok = /<html[^>]*\blang=/.test(sourceFile("../index.html") ?? "");
      return { high: ok ? 0 : 1, any: ok ? 0 : 1 };
    }
    case "text": {
      const css = sourceFile("styles/index.css") ?? "";
      const ok = /a11y-letter-spacing/.test(css);
      return { high: ok ? 0 : 1, any: ok ? 0 : 1 };
    }
    case "semantic": {
      const n = walk("", [".tsx"]).reduce(
        (t, f) =>
          t + semanticFindings(f, read(f) ?? "", false).filter((x) => x.severity === "high").length,
        0,
      );
      return { high: n, any: n };
    }
    default:
      return null;
  }
}
export async function run(actor: Actor, manual: Record<string, "pass" | "fail"> = {}) {
  mustManageA11y(actor);
  const results: Res[] = WCAG_CRITERIA.map((c) => {
    const m = manual[c.id];
    if (m) return { id: c.id, name: c.name, result: m, findings: 0, note: "Recorded by a tester" };
    const auto = c.auto ? autoCount(c.auto) : null;
    if (!c.auto)
      return {
        id: c.id,
        name: c.name,
        result: "manual" as const,
        findings: 0,
        note: "Needs a person with a browser and assistive technology",
      };
    if (!auto)
      return {
        id: c.id,
        name: c.name,
        result: "not_run" as const,
        findings: 0,
        note: "Source not available to this server",
      };
    return {
      id: c.id,
      name: c.name,
      result: criterionResult(auto.high, auto.any, c.auto),
      findings: auto.any,
      note: auto.any ? `${auto.any} source finding(s)` : "No source findings",
    };
  });
  const v = conformanceVerdict(results);
  const row = await prisma.a11yConformanceRun.create({
    data: {
      results: results as object,
      passCount: v.pass,
      failCount: v.fail,
      manualCount: v.manual,
      verdict: v.verdict,
      sourceAvailable: sourceAvailable(),
      runById: actor.id,
    },
  });
  await audit(actor.id, "a11y.wcag.run", "A11yConformanceRun", row.id, { verdict: v.verdict });
  return { id: row.id, ...v, results, sourceAvailable: sourceAvailable() };
}
export async function latest(actor: Actor) {
  mustViewA11y(actor);
  const r = await prisma.a11yConformanceRun.findFirst({ orderBy: { createdAt: "desc" } });
  return r ?? fail(404, "No conformance run yet.");
}
export async function history(actor: Actor) {
  mustViewA11y(actor);
  return prisma.a11yConformanceRun.findMany({
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      id: true,
      verdict: true,
      passCount: true,
      failCount: true,
      manualCount: true,
      createdAt: true,
    },
  });
}
