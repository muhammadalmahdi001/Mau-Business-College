import { defineService } from "../../core/service";
export interface Spec {
  id: string;
  label: string;
  nominal?: number;
  tolerance?: number;
  unit?: string;
  measured?: number;
  visualOk?: boolean;
  critical?: boolean;
}
export default defineService<
  { items: Spec[] },
  {
    results: Array<{ id: string; pass: boolean | null; deviation?: number; reason?: string }>;
    overall: "pass" | "fail" | "incomplete";
    criticalFailures: string[];
  }
>(
  {
    code: "POE-EVID-017",
    name: "Capture completed product checklists",
    roles: ["trainer", "internal_assessor", "attachment_supervisor"],
  },
  ({ items }) => {
    const results = items.map((i) => {
      if (i.nominal !== undefined) {
        if (i.measured === undefined)
          return { id: i.id, pass: null, reason: "measurement missing" };
        const dev = Math.round((i.measured - i.nominal) * 1e6) / 1e6;
        const tol = i.tolerance ?? 0;
        return {
          id: i.id,
          pass: Math.abs(dev) <= tol + 1e-9,
          deviation: dev,
          reason:
            Math.abs(dev) <= tol + 1e-9
              ? undefined
              : `deviation ${dev}${i.unit ?? ""} exceeds ±${tol}`,
        };
      }
      return i.visualOk === undefined
        ? { id: i.id, pass: null, reason: "not assessed" }
        : { id: i.id, pass: i.visualOk };
    });
    const crit = items.filter((i, k) => i.critical && results[k].pass === false).map((i) => i.id);
    return {
      results,
      overall: results.some((r) => r.pass === null)
        ? "incomplete"
        : results.every((r) => r.pass)
          ? "pass"
          : "fail",
      criticalFailures: crit,
    };
  },
);
