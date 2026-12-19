// A42 ACC002 — screen-reader compatibility from the source: names for buttons and iframes, heading order, status messages, and the page language. It does not claim a screen-reader run; ACC025 records those.
import { AUDITS } from "./a42-acc-rules.js";
import {
  sourceAudit,
  sourceFile,
  sourceAvailable,
  mustViewA11y,
  type Actor,
  type SourceOpts,
} from "./a42-kit.js";
import { semanticFindings } from "./a42-acc-rules.js";
import { walk, read } from "./ui-source-kit.js";
export function pageChecks() {
  if (!sourceAvailable())
    return { available: false, checks: [] as { check: string; ok: boolean }[] };
  const html = sourceFile("../index.html") ?? "";
  const css = sourceFile("styles/index.css") ?? "";
  const live = walk("components", [".tsx"])
    .filter((f) => /notif|toast|banner/i.test(f))
    .every((f) => /aria-live|role=/.test(read(f) ?? ""));
  return {
    available: true,
    checks: [
      { check: "<html lang> is set", ok: /<html[^>]*\blang=/.test(html) },
      { check: "Page has a <title>", ok: /<title>[^<]+<\/title>/.test(html) },
      {
        check: "A screen-reader-only utility class exists",
        ok:
          /sr-only/.test(css) || /sr-only/.test(sourceFile("components/PlatformChrome.tsx") ?? ""),
      },
      { check: "Notification surfaces announce changes", ok: live },
      {
        check: "Saved screen-reader preference changes the look (html.a11y-sr)",
        ok: /a11y-sr/.test(css),
      },
    ],
  };
}
export function audit(actor: Actor, o: SourceOpts = {}) {
  mustViewA11y(actor);
  const a = sourceAudit("keyboard", o);
  void AUDITS;
  const sem = sourceAuditSemantic(o);
  return { names: sem, keyboardHandlers: a.summary, page: pageChecks(), note: sem.note };
}
function sourceAuditSemantic(o: SourceOpts) {
  if (!sourceAvailable()) return sourceAudit("keyboard", o);
  const files = walk(o.sub ?? "", [".tsx"]);
  const findings = files.flatMap((f) => semanticFindings(f, read(f) ?? "", f.startsWith("pages/")));
  const byRule: Record<string, number> = {};
  for (const f of findings) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1;
  return {
    available: true,
    scanned: files.length,
    summary: {
      findings: findings.length,
      high: findings.filter((x) => x.severity === "high").length,
      byRule,
    },
    findings: findings.slice(0, Math.min(o.limit ?? 200, 1000)),
    note: "Source audit: reads names, roles and headings in the React code; it is not a screen-reader run.",
  };
}
