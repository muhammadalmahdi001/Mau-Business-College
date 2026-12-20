import { defineService } from "../../core/service";
/** Decides whether a derived (compressed) copy may be created. Originals are never modified; derived copies are for delivery only and never replace evidence of record. */
export default defineService<
  {
    file: { mime: string; sizeBytes: number; isEvidenceOfRecord: boolean };
    policy: { minBytes: number; allowedKinds: string[] };
    derivativeKind: "video_transcode" | "image_resize" | "pdf_optimise" | "zip";
  },
  { allowed: boolean; reason: string; modifiesOriginal: false; storeAs: "derivative" | null }
>(
  {
    code: "POE-STO-007",
    name: "Support approved evidence compression without modifying originals",
    roles: ["system_admin", "qa_officer"],
  },
  ({ file, policy, derivativeKind }) => {
    if (!policy.allowedKinds.includes(derivativeKind))
      return {
        allowed: false,
        reason: `${derivativeKind} is not an approved derivative`,
        modifiesOriginal: false as const,
        storeAs: null,
      };
    if (file.sizeBytes < policy.minBytes)
      return {
        allowed: false,
        reason: "file below the size threshold",
        modifiesOriginal: false as const,
        storeAs: null,
      };
    if (derivativeKind === "image_resize" && !file.mime.startsWith("image/"))
      return {
        allowed: false,
        reason: "not an image",
        modifiesOriginal: false as const,
        storeAs: null,
      };
    if (derivativeKind === "video_transcode" && !file.mime.startsWith("video/"))
      return {
        allowed: false,
        reason: "not a video",
        modifiesOriginal: false as const,
        storeAs: null,
      };
    return {
      allowed: true,
      reason: file.isEvidenceOfRecord
        ? "derivative allowed; the original remains the evidence of record"
        : "ok",
      modifiesOriginal: false as const,
      storeAs: "derivative" as const,
    };
  },
);
