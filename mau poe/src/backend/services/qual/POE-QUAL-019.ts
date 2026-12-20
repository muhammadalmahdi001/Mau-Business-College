import { defineService } from "../../core/service";
/** Flags possible alteration for HUMAN review only. Wording and output are deliberately non-accusatory (POE-QUAL-019). */
export default defineService<
  {
    storedSha256: string;
    currentSha256: string;
    metadataEdits?: number;
    timestampAnomalies?: number;
  },
  { flagged: boolean; signals: string[]; recommendedAction: string; misconductDetermined: false }
>(
  {
    code: "POE-QUAL-019",
    name: "Flag suspected alteration without automatically declaring misconduct",
    roles: "any",
  },
  (i) => {
    const s: string[] = [];
    if (i.storedSha256 !== i.currentSha256) s.push("stored file hash differs from recorded hash");
    if ((i.metadataEdits ?? 0) > 3) s.push("unusual number of metadata edits");
    if ((i.timestampAnomalies ?? 0) > 0) s.push("timestamp inconsistencies present");
    return {
      flagged: s.length > 0,
      signals: s,
      recommendedAction: s.length
        ? "Refer to the assessor for clarification with the learner; no conclusion is drawn automatically."
        : "No action",
      misconductDetermined: false,
    };
  },
);
