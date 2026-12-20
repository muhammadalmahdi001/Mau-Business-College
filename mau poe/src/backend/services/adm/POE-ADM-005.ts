import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
const DANGEROUS = [
  "application/x-msdownload",
  "application/x-sh",
  "application/javascript",
  "text/html",
  "application/x-httpd-php",
  "image/svg+xml",
];
export default defineService<
  {
    policy: {
      maxBytes: number;
      allowed: Record<string, string[]>;
      scanRequired: boolean;
      quotaPerLearnerMB: number;
    };
  },
  { valid: boolean; problems: string[]; warnings: string[] }
>(
  {
    code: "POE-ADM-005",
    name: "Configure evidence-size and file-type policies",
    roles: ["institution_admin", "qa_officer", "system_admin"],
  },
  ({ policy: x }) => {
    const p = new Problems();
    const w: string[] = [];
    p.check(x.maxBytes >= 1024 * 1024, "max size must be at least 1 MB");
    p.check(
      x.quotaPerLearnerMB * 1024 * 1024 >= x.maxBytes,
      "learner quota is smaller than the maximum file size",
    );
    for (const [mime, exts] of Object.entries(x.allowed)) {
      p.check(!DANGEROUS.includes(mime), `${mime} is not permitted for evidence`);
      p.check(
        exts.length > 0 && exts.every((e) => /^[a-z0-9]{1,6}$/.test(e)),
        `${mime}: invalid extensions`,
      );
    }
    if (!x.scanRequired) w.push("malware scanning is not required by this policy");
    if (x.maxBytes > 1024 * 1024 * 1024)
      w.push("files over 1 GB need resumable upload and async processing");
    return { valid: p.ok, problems: p.list, warnings: w };
  },
);
