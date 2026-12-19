// B6 ICT-017 security patch tracking. Pure: SLA clocks, npm-audit parsing, risk-acceptance rules.
import { DAY } from "./b6-util.js";

export const SEVERITIES = [
  { id: "critical", label: "Critical", days: 7 },
  { id: "high", label: "High", days: 14 },
  { id: "medium", label: "Medium", days: 30 },
  { id: "low", label: "Low", days: 90 },
] as const;
export const KINDS = ["npm", "os", "runtime", "database", "container", "other"] as const;
export const STATUSES = [
  { id: "open", label: "Open" },
  { id: "scheduled", label: "Scheduled" },
  { id: "applied", label: "Applied" },
  { id: "accepted_risk", label: "Risk accepted" },
  { id: "not_affected", label: "Not affected" },
] as const;
export const slaDays = (sev: string) => SEVERITIES.find((s) => s.id === sev)?.days ?? 30;
export const dueFor = (found: Date, sev: string) => new Date(found.getTime() + slaDays(sev) * DAY);
export const isOpen = (s: string) => s === "open" || s === "scheduled";
export const clock = (status: string, dueAt: Date, now: Date) => {
  if (!isOpen(status)) return { state: "closed", days: 0 };
  const d = Math.ceil((dueAt.getTime() - now.getTime()) / DAY);
  return { state: d < 0 ? "overdue" : d <= 3 ? "due_soon" : "on_track", days: d };
};
export const MAX_ACCEPT_DAYS = 180;

export type NewPatch = {
  component: string;
  kind: string;
  installed: string;
  fixedIn?: string | null;
  severity: string;
  advisory?: string | null;
};
export function problem(p: NewPatch): string | null {
  if (p.component.trim().length < 2) return "Name the component.";
  if (!(KINDS as readonly string[]).includes(p.kind)) return "Choose the kind of component.";
  if (!p.installed.trim()) return "Enter the installed version.";
  if (!SEVERITIES.some((s) => s.id === p.severity)) return "Choose a severity.";
  if (p.fixedIn && p.fixedIn.trim() === p.installed.trim())
    return "The fixed version is the one already installed.";
  return null;
}
export function decisionProblem(
  status: string,
  note: string,
  sev: string,
  role: string,
): string | null {
  if (!STATUSES.some((s) => s.id === status) || status === "open") return "Choose a status.";
  if (status === "applied")
    return note.trim().length < 5 ? "Say what was done, for example the new version." : null;
  if (status === "scheduled")
    return note.trim().length < 5 ? "Say when and how it will be done." : null;
  if (note.trim().length < 30) return "Explain in at least 30 characters.";
  if (
    status === "accepted_risk" &&
    sev === "critical" &&
    role !== "PRINCIPAL" &&
    role !== "SUPER_ADMIN"
  )
    return "Only the Principal can accept the risk of a critical issue.";
  return null;
}
/** Reads `npm audit --json` (v7+ format and the older advisories format). */
export function parseNpmAudit(text: string): {
  component: string;
  installed: string;
  fixedIn: string | null;
  severity: string;
  advisory: string | null;
}[] {
  let j: any;
  try {
    j = JSON.parse(text);
  } catch {
    return [];
  }
  const out: ReturnType<typeof parseNpmAudit> = [];
  const norm = (s: string) => (s === "moderate" ? "medium" : s === "info" ? "low" : s);
  if (j?.vulnerabilities && typeof j.vulnerabilities === "object") {
    for (const [name, v] of Object.entries<any>(j.vulnerabilities)) {
      const via = (Array.isArray(v.via) ? v.via : []).find((x: any) => typeof x === "object");
      const fix =
        v.fixAvailable && typeof v.fixAvailable === "object"
          ? `${v.fixAvailable.name}@${v.fixAvailable.version}`
          : null;
      out.push({
        component: name,
        installed: v.range ?? "unknown",
        fixedIn: fix,
        severity: norm(String(v.severity ?? "low")),
        advisory: via?.url ?? via?.title ?? null,
      });
    }
  } else if (j?.advisories) {
    for (const a of Object.values<any>(j.advisories))
      out.push({
        component: a.module_name,
        installed: (a.findings?.[0]?.version as string) ?? "unknown",
        fixedIn: a.patched_versions && a.patched_versions !== "<0.0.0" ? a.patched_versions : null,
        severity: norm(String(a.severity)),
        advisory: a.url ?? a.title ?? null,
      });
  }
  return out.filter((x) =>
    (SEVERITIES as readonly { id: string }[]).some((s) => s.id === x.severity),
  );
}
export const tallyBy = (rows: { severity: string; status: string; dueAt: Date }[], now: Date) =>
  SEVERITIES.map((s) => {
    const r = rows.filter((x) => x.severity === s.id && isOpen(x.status));
    return {
      severity: s.id,
      label: s.label,
      open: r.length,
      overdue: r.filter((x) => x.dueAt.getTime() < now.getTime()).length,
    };
  });
