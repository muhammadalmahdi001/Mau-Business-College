import { defineService } from "../../core/service";

export interface LeastPrivilegeOutput {
  excess: Record<string, string[]>;
  missing: Record<string, string[]>;
  wildcards: string[];
  unknownRoles: string[];
  compliant: boolean;
}

/** Compares what each role is actually granted with the minimum baseline and lists excess, missing and wildcard grants. */
export default defineService<
  { granted: Record<string, string[]>; baseline: Record<string, string[]> },
  LeastPrivilegeOutput
>(
  {
    code: "POE-SEC-008",
    name: "Apply least-privilege access by default",
    roles: ["qa_officer", "auditor", "institution_admin", "system_admin"],
  },
  ({ granted, baseline }) => {
    const excess: Record<string, string[]> = {};
    const missing: Record<string, string[]> = {};
    const wildcards: string[] = [];
    for (const [role, perms] of Object.entries(granted)) {
      if (perms.some((p) => p === "*" || p.endsWith(":*"))) wildcards.push(role);
      const base = new Set(baseline[role] ?? []);
      const e = perms.filter((p) => !base.has(p) && p !== "*").sort();
      if (e.length) excess[role] = e;
      const m = [...base].filter((p) => !perms.includes(p) && !perms.includes("*")).sort();
      if (m.length) missing[role] = m;
    }
    const unknownRoles = Object.keys(granted)
      .filter((r) => !(r in baseline))
      .sort();
    return {
      excess,
      missing,
      wildcards: wildcards.sort(),
      unknownRoles,
      compliant: !Object.keys(excess).length && !wildcards.length && !unknownRoles.length,
    };
  },
);
