import { defineService } from "../../core/service";
export interface EligibilityRule {
  id: string;
  label: string;
  kind:
    | "national_id"
    | "min_age"
    | "prior_certificate"
    | "passport_photo"
    | "fee_paid"
    | "attendance_pct"
    | "custom_flag";
  params?: Record<string, number | string>;
}
/** Candidate eligibility checks run from rules the college configures. Kenyan national ID numbers are 7-8 digits; everything else (ages, prerequisites, fees) comes from the configured rule, not from this code. */
export default defineService<
  {
    rules: EligibilityRule[];
    candidate: {
      nationalId?: string;
      dateOfBirth?: string;
      certificates?: string[];
      hasPhoto?: boolean;
      feePaid?: boolean;
      attendancePct?: number;
      flags?: Record<string, boolean>;
    };
    examDate: string;
  },
  {
    eligible: boolean;
    results: Array<{ id: string; label: string; passed: boolean; detail: string }>;
  }
>(
  {
    code: "POE-NITA-010",
    name: "Support candidate eligibility-document checks",
    roles: ["registrar", "centre_manager", "programme_coordinator"],
  },
  ({ rules, candidate: c, examDate }) => {
    const results = rules.map((r) => {
      let ok = false;
      let detail = "";
      switch (r.kind) {
        case "national_id":
          ok = /^\d{7,8}$/.test((c.nationalId ?? "").trim());
          detail = ok
            ? "format valid (7-8 digits); not verified against the registry"
            : "must be 7 or 8 digits";
          break;
        case "min_age": {
          const min = Number(r.params?.years ?? 0);
          if (!c.dateOfBirth) {
            detail = "date of birth missing";
            break;
          }
          const d = new Date(c.dateOfBirth);
          const e = new Date(examDate);
          let age = e.getUTCFullYear() - d.getUTCFullYear();
          if (
            e.getUTCMonth() < d.getUTCMonth() ||
            (e.getUTCMonth() === d.getUTCMonth() && e.getUTCDate() < d.getUTCDate())
          )
            age--;
          ok = age >= min;
          detail = `${age} on exam day, ${min} required`;
          break;
        }
        case "prior_certificate":
          ok = (c.certificates ?? []).includes(String(r.params?.name));
          detail = ok ? "on file" : `'${r.params?.name}' not on file`;
          break;
        case "passport_photo":
          ok = !!c.hasPhoto;
          detail = ok ? "on file" : "missing";
          break;
        case "fee_paid":
          ok = !!c.feePaid;
          detail = ok ? "paid" : "not paid";
          break;
        case "attendance_pct": {
          const min = Number(r.params?.min ?? 0);
          ok = (c.attendancePct ?? 0) >= min;
          detail = `${c.attendancePct ?? 0}% attended, ${min}% required`;
          break;
        }
        case "custom_flag":
          ok = !!c.flags?.[String(r.params?.flag)];
          detail = ok ? "confirmed" : "not confirmed";
          break;
      }
      return { id: r.id, label: r.label, passed: ok, detail };
    });
    return { eligible: results.every((x) => x.passed), results };
  },
);
