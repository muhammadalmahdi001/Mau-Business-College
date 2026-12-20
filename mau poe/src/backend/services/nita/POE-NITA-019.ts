import { defineService } from "../../core/service";
/** Measurement/inspection record: pass/fail is computed from supplied nominal+tolerance (taken from the practical task specification); no tolerance values are assumed. */
export default defineService<
  {
    measurements: Array<{
      id: string;
      characteristic: string;
      nominal: number;
      tolerance: number;
      measured?: number;
      instrumentId: string;
      unit: string;
    }>;
    instruments: Array<{ id: string; calibrationDueOn: string }>;
    inspectedOn: string;
  },
  {
    results: Array<{ id: string; pass: boolean | null; deviation?: number; note?: string }>;
    allWithinTolerance: boolean;
    instrumentIssues: string[];
  }
>(
  {
    code: "POE-NITA-019",
    name: "Support measurement and inspection records where applicable",
    roles: ["internal_assessor", "trainer", "centre_manager"],
  },
  ({ measurements, instruments, inspectedOn }) => {
    const inst = new Map(instruments.map((i) => [i.id, i]));
    const issues = new Set<string>();
    const results = measurements.map((m) => {
      const ins = inst.get(m.instrumentId);
      if (!ins) issues.add(`${m.instrumentId}: not registered`);
      else if (ins.calibrationDueOn < inspectedOn)
        issues.add(`${m.instrumentId}: calibration expired ${ins.calibrationDueOn}`);
      if (m.measured === undefined) return { id: m.id, pass: null, note: "not measured" };
      const dev = Math.round((m.measured - m.nominal) * 1e6) / 1e6;
      const pass = Math.abs(dev) <= m.tolerance + 1e-9;
      return {
        id: m.id,
        pass,
        deviation: dev,
        note: pass
          ? undefined
          : `${m.characteristic} out of tolerance by ${Math.round((Math.abs(dev) - m.tolerance) * 1e6) / 1e6}${m.unit}`,
      };
    });
    return {
      results,
      allWithinTolerance: results.every((r) => r.pass === true) && issues.size === 0,
      instrumentIssues: [...issues].sort(),
    };
  },
);
