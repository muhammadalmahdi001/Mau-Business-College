// A42 — shared helpers for the ACC, PATH, SKL and ANA services: roles, the frontend source-audit runner, and small table/format helpers. Re-exports the A41 kit.
export * from "./a41-kit.js";
import { available, read, walk } from "./ui-source-kit.js";
import { AUDITS, summarise, type Finding } from "./a42-acc-rules.js";
import { fail, mustBeRole, type Actor } from "./a41-kit.js";
export const A11Y_STAFF = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "AUDITOR",
  "REGISTRAR",
  "COUNSELLOR",
  "TRAINER",
] as const;
export const A11Y_MANAGERS = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL"] as const;
export const PATH_MANAGERS = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
] as const;
export const PATH_VIEWERS = [
  ...PATH_MANAGERS,
  "TRAINER",
  "QA_OFFICER",
  "AUDITOR",
  "COUNSELLOR",
] as const;
export const mustManageA11y = (a: Actor) =>
  mustBeRole(a, A11Y_MANAGERS, "Accessibility management is for QA, ICT and senior staff.");
export const mustViewA11y = (a: Actor) =>
  mustBeRole(a, A11Y_STAFF, "Accessibility reports are for staff.");
export const mustManagePath = (a: Actor) =>
  mustBeRole(a, PATH_MANAGERS, "Only programme staff can change learning paths.");
export const mustViewPath = (a: Actor) =>
  mustBeRole(a, PATH_VIEWERS, "Path reports are for staff.");
export const asTableOf = (
  key: string,
  title: string,
  columns: { key: string; label: string }[],
  rows: Record<string, unknown>[],
  note?: string,
) => ({ key, title, columns, rows, generatedAt: new Date(), note });

export type SourceOpts = { sub?: string; page?: string; limit?: number };
export type SourceAudit = {
  available: boolean;
  scanned: number;
  summary: ReturnType<typeof summarise>;
  findings: Finding[];
  note: string;
};
const NOT_HERE =
  "The React source is not deployed beside the API in this environment, so a source audit cannot run here. Run it from a repository checkout or CI.";
/** Runs one of the pure source rules over the frontend files. This reads the code; it does not run a browser or a screen reader. */
export function sourceAudit(
  kind: keyof typeof AUDITS,
  o: SourceOpts = {},
  exts = [".tsx"],
): SourceAudit {
  if (!available())
    return {
      available: false,
      scanned: 0,
      summary: summarise([], 0),
      findings: [],
      note: NOT_HERE,
    };
  let files = walk(o.sub ?? "", exts);
  if (o.page) files = files.filter((f) => f.toLowerCase().includes(o.page!.toLowerCase()));
  const findings: Finding[] = [];
  for (const f of files) {
    const src = read(f);
    if (src) findings.push(...AUDITS[kind](f, src));
  }
  const cap = Math.min(Math.max(o.limit ?? 200, 1), 1000);
  return {
    available: true,
    scanned: files.length,
    summary: summarise(findings, files.length),
    findings: findings.slice(0, cap),
    note: "Source audit: reads the React code for patterns that break assistive technology. It does not replace a screen-reader or keyboard run in a real browser.",
  };
}
export const sourceTable = (key: string, title: string, a: SourceAudit) =>
  asTableOf(
    key,
    title,
    [
      { key: "file", label: "File" },
      { key: "line", label: "Line" },
      { key: "rule", label: "Rule" },
      { key: "severity", label: "Severity" },
      { key: "detail", label: "Problem" },
    ],
    a.findings as unknown as Record<string, unknown>[],
    a.note,
  );
export const sourceFile = (rel: string) => (available() ? read(rel) : null);
export const sourceAvailable = available;
export const staffOnly = (actor: Actor, roles: readonly string[], msg = "Not allowed.") => {
  if (!roles.includes(actor.role)) fail(403, msg);
};
export const cleanText = (s: string, max = 2000) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim()
    .slice(0, max);
