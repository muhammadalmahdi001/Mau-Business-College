import { defineService } from "../../core/service";
export interface Dimension {
  name: string;
  nominal: number;
  tolerance: number;
  unit: string;
}
/** Judges a finished product against its specification: each measured dimension must be within tolerance, the photo hash and timestamp must exist, and the work must fall inside the practical window. Reports exact deviations, not just pass/fail. */
export default defineService<
  {
    spec: Dimension[];
    measured: Array<{ name: string; value: number; unit: string }>;
    photoSha256?: string;
    madeAt: string;
    window: { from: string; to: string };
    visualChecks?: Array<{ item: string; ok: boolean }>;
  },
  {
    conforms: boolean;
    dimensions: Array<{
      name: string;
      nominal: number;
      measured: number | null;
      deviation: number | null;
      withinTolerance: boolean;
      note?: string;
    }>;
    problems: string[];
  }
>(
  {
    code: "POE-NITA-017",
    name: "Support product or work-output evidence",
    roles: ["internal_assessor", "trainer", "programme_coordinator"],
  },
  ({ spec, measured, photoSha256, madeAt, window, visualChecks = [] }) => {
    const problems: string[] = [];
    const dimensions = spec.map((d) => {
      const m = measured.find((x) => x.name === d.name);
      if (!m) {
        problems.push(`${d.name}: not measured`);
        return {
          name: d.name,
          nominal: d.nominal,
          measured: null,
          deviation: null,
          withinTolerance: false,
          note: "missing",
        };
      }
      if (m.unit !== d.unit) {
        problems.push(`${d.name}: measured in ${m.unit}, specification is in ${d.unit}`);
        return {
          name: d.name,
          nominal: d.nominal,
          measured: m.value,
          deviation: null,
          withinTolerance: false,
          note: "unit mismatch",
        };
      }
      const dev = Math.round((m.value - d.nominal) * 1e6) / 1e6;
      const ok = Math.abs(dev) <= d.tolerance + 1e-9;
      if (!ok)
        problems.push(
          `${d.name}: ${dev > 0 ? "+" : ""}${dev}${d.unit} outside +/-${d.tolerance}${d.unit}`,
        );
      return {
        name: d.name,
        nominal: d.nominal,
        measured: m.value,
        deviation: dev,
        withinTolerance: ok,
      };
    });
    if (!photoSha256 || !/^[a-f0-9]{64}$/i.test(photoSha256))
      problems.push("a photograph of the product (with its file hash) is required");
    if (madeAt < window.from || madeAt > window.to)
      problems.push("product was made outside the practical assessment window");
    for (const v of visualChecks) if (!v.ok) problems.push(`visual check failed: ${v.item}`);
    return { conforms: !problems.length, dimensions, problems };
  },
);
