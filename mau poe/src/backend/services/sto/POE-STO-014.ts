import { defineService } from "../../core/service";
const PREFERRED: Record<string, { format: string; note: string }> = {
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
    format: "application/pdf",
    note: "PDF/A copy recommended for long-term access",
  },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
    format: "text/csv",
    note: "CSV copy keeps values readable without Office",
  },
  "image/jpeg": { format: "image/jpeg", note: "already widely supported" },
  "image/png": { format: "image/png", note: "lossless, widely supported" },
  "video/mp4": { format: "video/mp4", note: "H.264/AAC is widely supported; keep original" },
  "audio/mpeg": { format: "audio/mpeg", note: "widely supported" },
  "application/pdf": { format: "application/pdf", note: "prefer PDF/A where the source allows" },
};
export default defineService<
  { files: Array<{ id: string; mime: string; proprietary?: boolean }> },
  Array<{ id: string; keepOriginal: true; archivalFormat: string | null; note: string }>
>(
  {
    code: "POE-STO-014",
    name: "Support long-term archival formats where feasible",
    roles: ["system_admin", "qa_officer", "registrar"],
  },
  ({ files }) =>
    files.map((f) => {
      const p = PREFERRED[f.mime];
      return {
        id: f.id,
        keepOriginal: true as const,
        archivalFormat: p ? p.format : null,
        note: p
          ? p.note
          : f.proprietary
            ? "proprietary format: keep original and record the required software/version"
            : "no archival conversion known; keep original and document the format",
      };
    }),
);
