import { defineService, ensure } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface CreationDateInput {
  claimedCreatedAt?: string;
  fileModifiedAt?: string;
  exifOriginalAt?: string;
  uploadedAt: string;
  submittedAt?: string;
  windowStart?: string;
  windowEnd?: string;
  maxDivergenceDays?: number;
}
export interface CreationDateOutput {
  resolved: string | null;
  basis: "exif" | "claimed" | "file_modified" | "none";
  confidence: "high" | "medium" | "low";
  flags: string[];
}

/** Resolves an evidence creation date from the sources available, preferring camera metadata, and flags implausible dates. */
export default defineService<CreationDateInput, CreationDateOutput>(
  {
    code: "POE-EVID-027",
    name: "Record the evidence creation date",
    roles: ["student", "trainer", "internal_assessor", "attachment_supervisor"],
  },
  (i) => {
    ensure(isoOk(i.uploadedAt), "uploadedAt must be a valid date");
    const flags: string[] = [];
    const up = Date.parse(i.uploadedAt);
    const maxDiv = i.maxDivergenceDays ?? 2;
    const cand: Array<{ basis: "exif" | "claimed" | "file_modified"; at: string }> = [];
    (["exif", "claimed", "file_modified"] as const).forEach((b) => {
      const v =
        b === "exif" ? i.exifOriginalAt : b === "claimed" ? i.claimedCreatedAt : i.fileModifiedAt;
      if (!v) return;
      if (!isoOk(v)) {
        flags.push(`${b} date is not a valid date`);
        return;
      }
      if (Date.parse(v) > up + 5 * 60000) {
        flags.push(`${b} date is after the upload time`);
        return;
      }
      cand.push({ basis: b, at: v });
    });
    if (cand.length === 0)
      return {
        resolved: null,
        basis: "none",
        confidence: "low",
        flags: [...flags, "no usable creation date; assessor must rely on the upload date"],
      };
    const chosen = cand[0];
    const spread =
      Math.max(...cand.map((c) => Date.parse(c.at))) -
      Math.min(...cand.map((c) => Date.parse(c.at)));
    if (spread / 86400000 > maxDiv)
      flags.push(`date sources differ by ${Math.round(spread / 86400000)} days`);
    if (i.windowStart && Date.parse(chosen.at) < Date.parse(i.windowStart))
      flags.push("created before the assessment window opened");
    if (i.windowEnd && Date.parse(chosen.at) > Date.parse(i.windowEnd))
      flags.push("created after the assessment window closed");
    if (i.submittedAt && Date.parse(chosen.at) > Date.parse(i.submittedAt))
      flags.push("created after the portfolio was submitted");
    const confidence =
      chosen.basis === "exif" && cand.length > 1 && spread / 86400000 <= maxDiv
        ? "high"
        : chosen.basis === "file_modified" || flags.length > 0
          ? "low"
          : "medium";
    return { resolved: chosen.at, basis: chosen.basis, confidence, flags };
  },
);
