import { defineService } from "../../core/service";

export interface AppealAttachment {
  name: string;
  mime: string;
  sizeBytes: number;
  sha256: string;
  describes: string;
  relatesToEvidenceId?: string;
}
export interface AttachmentsOutput {
  accepted: string[];
  rejected: Array<{ name: string; reason: string }>;
  totalBytes: number;
  withinLimits: boolean;
}

/** Screens appeal supporting documents for type, size, count, integrity hash and a stated purpose; files are never altered. */
export default defineService<
  {
    attachments: AppealAttachment[];
    allowedMimes: string[];
    maxFileBytes: number;
    maxTotalBytes: number;
    maxFiles: number;
  },
  AttachmentsOutput
>(
  {
    code: "POE-APPEAL-003",
    name: "Capture supporting documentation",
    roles: ["student", "programme_coordinator", "qa_officer"],
  },
  ({ attachments, allowedMimes, maxFileBytes, maxTotalBytes, maxFiles }) => {
    const accepted: string[] = [];
    const rejected: AttachmentsOutput["rejected"] = [];
    let total = 0;
    const seen = new Set<string>();
    for (const a of attachments) {
      const why: string[] = [];
      if (!/^[^\\/:*?"<>|]{1,120}$/.test(a.name) || a.name.includes(".."))
        why.push("unsafe file name");
      if (!allowedMimes.includes(a.mime)) why.push(`type ${a.mime} is not allowed`);
      if (a.sizeBytes <= 0 || a.sizeBytes > maxFileBytes)
        why.push(`size ${a.sizeBytes} is outside 1..${maxFileBytes} bytes`);
      if (!/^[a-f0-9]{64}$/.test(a.sha256)) why.push("missing SHA-256");
      else if (seen.has(a.sha256)) why.push("duplicate of another attachment");
      else seen.add(a.sha256);
      if (a.describes.trim().length < 10) why.push("say what the document shows (10+ characters)");
      if (accepted.length >= maxFiles) why.push(`more than ${maxFiles} files`);
      if (total + a.sizeBytes > maxTotalBytes) why.push("total size limit exceeded");
      if (why.length) rejected.push({ name: a.name, reason: why.join("; ") });
      else {
        accepted.push(a.name);
        total += a.sizeBytes;
      }
    }
    return { accepted, rejected, totalBytes: total, withinLimits: rejected.length === 0 };
  },
);
