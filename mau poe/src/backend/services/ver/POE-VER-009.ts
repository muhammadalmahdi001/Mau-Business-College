import { defineService } from "../../core/service";
type Dim = "authenticity" | "validity" | "currency" | "sufficiency";
export default defineService<
  {
    findings: Array<{ evidenceId: string; dimension: Dim; ok: boolean; note?: string }>;
    dimensions?: Dim[];
  },
  {
    verdict: "confirmed" | "confirmed_with_actions" | "not_confirmed" | "incomplete";
    byDimension: Record<string, { checked: number; failed: number }>;
    failedEvidence: string[];
    missingDimensions: string[];
  }
>(
  {
    code: "POE-VER-009",
    name: "Verify evidence authenticity, validity, currency and sufficiency",
    roles: ["internal_verifier", "external_verifier"],
  },
  ({ findings, dimensions = ["authenticity", "validity", "currency", "sufficiency"] }) => {
    const by: Record<string, { checked: number; failed: number }> = {};
    for (const d of dimensions) by[d] = { checked: 0, failed: 0 };
    for (const f of findings) {
      const b = (by[f.dimension] ??= { checked: 0, failed: 0 });
      b.checked++;
      if (!f.ok) b.failed++;
    }
    const missing = dimensions.filter((d) => !by[d].checked);
    const failed = [...new Set(findings.filter((f) => !f.ok).map((f) => f.evidenceId))].sort();
    const noNote = findings.some((f) => !f.ok && !(f.note ?? "").trim());
    return {
      verdict:
        missing.length || noNote
          ? "incomplete"
          : failed.length === 0
            ? "confirmed"
            : by.authenticity.failed
              ? "not_confirmed"
              : failed.length / new Set(findings.map((f) => f.evidenceId)).size > 0.25
                ? "not_confirmed"
                : "confirmed_with_actions",
      byDimension: by,
      failedEvidence: failed,
      missingDimensions: missing,
    };
  },
);
