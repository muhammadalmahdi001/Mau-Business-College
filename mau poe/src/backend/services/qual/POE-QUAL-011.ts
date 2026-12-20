import { defineService } from "../../core/service";
export default defineService<
  {
    declaredCollectedAt: string;
    fileCreatedAt?: string;
    fileModifiedAt?: string;
    uploadedAt: string;
    declaredMime: string;
    sniffedMime?: string;
    placementStart?: string;
    placementEnd?: string;
  },
  {
    findings: Array<{ code: string; message: string; severity: "info" | "review" }>;
    requiresHumanReview: boolean;
  }
>(
  {
    code: "POE-QUAL-011",
    name: "Support metadata consistency checks",
    roles: ["internal_assessor", "internal_verifier", "qa_officer", "rpl_assessor"],
  },
  (i) => {
    const f: Array<{ code: string; message: string; severity: "info" | "review" }> = [];
    const d = (s?: string) => (s ? new Date(s).getTime() : NaN);
    if (d(i.declaredCollectedAt) > d(i.uploadedAt))
      f.push({
        code: "FUTURE_COLLECTION",
        message: "collection date is after upload date",
        severity: "review",
      });
    if (!isNaN(d(i.fileCreatedAt)) && d(i.fileCreatedAt) - d(i.declaredCollectedAt) > 86400000 * 1)
      f.push({
        code: "CREATED_AFTER_DECLARED",
        message: "file creation metadata is later than declared collection date",
        severity: "review",
      });
    if (!isNaN(d(i.fileModifiedAt)) && d(i.fileModifiedAt) > d(i.uploadedAt))
      f.push({
        code: "MODIFIED_AFTER_UPLOAD",
        message: "file modified timestamp is after upload",
        severity: "review",
      });
    if (i.sniffedMime && i.sniffedMime !== i.declaredMime)
      f.push({
        code: "MIME_MISMATCH",
        message: `declared ${i.declaredMime}, detected ${i.sniffedMime}`,
        severity: "review",
      });
    if (
      i.placementStart &&
      i.placementEnd &&
      (d(i.declaredCollectedAt) < d(i.placementStart) ||
        d(i.declaredCollectedAt) > d(i.placementEnd))
    )
      f.push({
        code: "OUTSIDE_PLACEMENT",
        message: "workplace evidence dated outside placement period",
        severity: "review",
      });
    return { findings: f, requiresHumanReview: f.some((x) => x.severity === "review") };
  },
);
