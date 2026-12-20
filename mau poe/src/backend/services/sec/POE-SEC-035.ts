import { defineService } from "../../core/service";
/** Static policy probe: given a role/action matrix under test, flags rows that allow more than the declared least-privilege baseline. */
export default defineService<
  {
    observed: Array<{ role: string; action: string; allowed: boolean }>;
    baseline: Array<{ role: string; action: string }>;
  },
  {
    escalations: Array<{ role: string; action: string }>;
    missingAllowed: Array<{ role: string; action: string }>;
  }
>(
  {
    code: "POE-SEC-035",
    name: "Test access controls for horizontal and vertical privilege escalation",
    roles: ["qa_officer", "system_admin", "auditor"],
  },
  ({ observed, baseline }) => {
    const k = (x: { role: string; action: string }) => `${x.role}|${x.action}`;
    const base = new Set(baseline.map(k));
    return {
      escalations: observed
        .filter((o) => o.allowed && !base.has(k(o)))
        .map(({ role, action }) => ({ role, action })),
      missingAllowed: baseline.filter((b) => !observed.some((o) => o.allowed && k(o) === k(b))),
    };
  },
);
