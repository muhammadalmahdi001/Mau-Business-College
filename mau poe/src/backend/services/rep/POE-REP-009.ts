import { defineService } from "../../core/service";
import { pct } from "../../core/text";

export type QualityStatus =
  | "passed"
  | "passed_with_warnings"
  | "failed"
  | "overridden"
  | "unchecked";
export interface QualityRow {
  evidenceId: string;
  status: QualityStatus;
  unitId: string;
  assessorId?: string;
}
export interface QualityReportOutput {
  total: number;
  counts: Record<QualityStatus, number>;
  pct: Record<QualityStatus, number>;
  overrideRatePct: number;
  byUnit: Array<{ unitId: string; total: number; failed: number; failedPct: number }>;
  unitsAboveFailThreshold: string[];
}

/** Summarises evidence-quality outcomes: status mix, override rate, and the units whose failure rate exceeds a threshold. */
export default defineService<
  { rows: QualityRow[]; failThresholdPct?: number },
  QualityReportOutput
>(
  {
    code: "POE-REP-009",
    name: "Report evidence-quality outcomes",
    roles: [
      "qa_officer",
      "programme_coordinator",
      "internal_verifier",
      "centre_manager",
      "auditor",
    ],
  },
  ({ rows, failThresholdPct = 20 }) => {
    const keys: QualityStatus[] = [
      "passed",
      "passed_with_warnings",
      "failed",
      "overridden",
      "unchecked",
    ];
    const counts = Object.fromEntries(
      keys.map((k) => [k, rows.filter((r) => r.status === k).length]),
    ) as Record<QualityStatus, number>;
    const percent = Object.fromEntries(keys.map((k) => [k, pct(counts[k], rows.length)])) as Record<
      QualityStatus,
      number
    >;
    const checked = rows.length - counts.unchecked;
    const units = [...new Set(rows.map((r) => r.unitId))].sort();
    const byUnit = units.map((unitId) => {
      const m = rows.filter((r) => r.unitId === unitId);
      const failed = m.filter((r) => r.status === "failed").length;
      return { unitId, total: m.length, failed, failedPct: pct(failed, m.length) };
    });
    return {
      total: rows.length,
      counts,
      pct: percent,
      overrideRatePct: pct(counts.overridden, checked),
      byUnit,
      unitsAboveFailThreshold: byUnit
        .filter((u) => u.failedPct > failThresholdPct)
        .map((u) => u.unitId),
    };
  },
);
