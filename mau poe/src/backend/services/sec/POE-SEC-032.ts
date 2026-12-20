import { defineService } from "../../core/service";
export default defineService<
  {
    consent: {
      subjectId: string;
      purposes: string[];
      givenAt: string;
      withdrawnAt?: string;
      version: string;
      capturedBy: string;
      method: "portal_checkbox" | "signed_form" | "verbal_recorded";
    };
    requiredPurpose: string;
    currentPolicyVersion: string;
    subjectIsMinor?: boolean;
    guardianConsentRecorded?: boolean;
    asOf: string;
  },
  { valid: boolean; reasons: string[]; needsRenewal: boolean }
>(
  {
    code: "POE-SEC-032",
    name: "Enforce applicable consent and lawful-processing requirements",
    roles: "any",
  },
  ({
    consent: c,
    requiredPurpose,
    currentPolicyVersion,
    subjectIsMinor,
    guardianConsentRecorded,
    asOf,
  }) => {
    const r: string[] = [];
    if (!c.purposes.includes(requiredPurpose))
      r.push(`no consent for purpose '${requiredPurpose}'`);
    if (c.withdrawnAt && c.withdrawnAt <= asOf) r.push("consent withdrawn");
    if (c.givenAt > asOf) r.push("consent dated in the future");
    if (subjectIsMinor && !guardianConsentRecorded) r.push("guardian consent required for a minor");
    const renew = c.version !== currentPolicyVersion;
    return { valid: !r.length, reasons: r, needsRenewal: renew };
  },
);
