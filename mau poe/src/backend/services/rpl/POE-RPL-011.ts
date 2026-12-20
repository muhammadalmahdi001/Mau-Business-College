import { defineService } from "../../core/service";
export default defineService<
  {
    items: Array<{
      evidenceId: string;
      checks: Array<{
        method:
          | "original_sighted"
          | "referee_confirmed"
          | "issuer_verified"
          | "interview_confirmed"
          | "practical_demonstrated";
        passed: boolean;
      }>;
    }>;
    minIndependentChecks?: number;
  },
  Array<{
    evidenceId: string;
    verified: boolean;
    passed: string[];
    failed: string[];
    reason?: string;
  }>
>(
  {
    code: "POE-RPL-011",
    name: "Support evidence verification and authenticity checks",
    roles: ["rpl_assessor", "internal_verifier"],
  },
  ({ items, minIndependentChecks = 2 }) =>
    items.map((i) => {
      const pass = i.checks.filter((c) => c.passed).map((c) => c.method);
      const fail = i.checks.filter((c) => !c.passed).map((c) => c.method);
      const ok = pass.length >= minIndependentChecks && !fail.length;
      return {
        evidenceId: i.evidenceId,
        verified: ok,
        passed: pass,
        failed: fail,
        reason: ok
          ? undefined
          : fail.length
            ? `failed: ${fail.join(", ")}`
            : `needs ${minIndependentChecks} independent checks, has ${pass.length}`,
      };
    }),
);
