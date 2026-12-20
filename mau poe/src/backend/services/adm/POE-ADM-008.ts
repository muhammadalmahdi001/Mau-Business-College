import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    config: {
      reviewSlaDays: number;
      remediationDays: Record<"minor" | "major" | "critical", number>;
      appealWindowDays: number;
      resubmissionLimit: number;
      reminderDays: number[];
      extensionMaxDays: number;
    };
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-ADM-008",
    name: "Configure review and remediation deadlines",
    roles: ["institution_admin", "qa_officer"],
  },
  ({ config: c }) => {
    const p = new Problems();
    p.check(c.reviewSlaDays >= 1 && c.reviewSlaDays <= 60, "review SLA 1-60 days");
    p.check(
      c.remediationDays.critical < c.remediationDays.major &&
        c.remediationDays.major < c.remediationDays.minor,
      "remediation days must shrink with severity (critical < major < minor)",
    );
    p.check(c.appealWindowDays >= 5, "appeal window must be at least 5 days");
    p.check(c.resubmissionLimit >= 1 && c.resubmissionLimit <= 10, "resubmission limit 1-10");
    p.check(
      c.reminderDays.every((d, i, a) => d > 0 && (i === 0 || d < a[i - 1])),
      "reminder days must be positive and strictly descending",
    );
    p.check(c.extensionMaxDays >= 1 && c.extensionMaxDays <= 90, "extension max 1-90 days");
    return { valid: p.ok, problems: p.list };
  },
);
