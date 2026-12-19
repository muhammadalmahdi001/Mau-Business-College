// B2 APP-011 — corrections to application details. Pure.
export const CORRECTABLE: Record<string, { label: string; max: number }> = {
  fullName: { label: "Full name", max: 120 },
  phone: { label: "Phone number", max: 20 },
  kcseIndex: { label: "KCSE index number", max: 20 },
  kcseGrade: { label: "KCSE mean grade", max: 4 },
  studyMode: { label: "Study mode", max: 20 },
};
const GRADES = ["A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "E"];
const STUDY_MODES = ["FULL_TIME", "PART_TIME", "ONLINE", "BLENDED"];

export function normaliseValue(field: string, raw: string): string {
  const v = raw.trim().replace(/\s+/g, " ");
  if (field === "kcseGrade") return v.toUpperCase();
  if (field === "studyMode") return v.toUpperCase().replace(/[\s-]+/g, "_");
  if (field === "phone") return v.replace(/[\s-]/g, "");
  return v;
}

export function validateCorrection(field: string, raw: string): string | null {
  const spec = CORRECTABLE[field];
  if (!spec) return "That detail cannot be corrected here. Contact admissions.";
  const v = normaliseValue(field, raw);
  if (!v) return `Enter the new ${spec.label.toLowerCase()}.`;
  if (v.length > spec.max) return `${spec.label} is too long.`;
  if (field === "fullName" && v.split(" ").length < 2) return "Enter your first and last name.";
  if (field === "phone" && !/^(\+254|0)[17]\d{8}$/.test(v))
    return "Enter a Kenyan phone number such as 0712345678 or +254712345678.";
  if (field === "kcseGrade" && !GRADES.includes(v))
    return `KCSE grade must be one of ${GRADES.join(", ")}.`;
  if (field === "kcseIndex" && !/^\d{8,11}(\/\d{4})?$/.test(v))
    return "A KCSE index looks like 12345678901 or 12345678901/2022.";
  if (field === "studyMode" && !STUDY_MODES.includes(v))
    return `Study mode must be one of ${STUDY_MODES.join(", ").replace(/_/g, " ").toLowerCase()}.`;
  return null;
}

export function requestProblem(input: {
  applicationStatus: string;
  closed: boolean;
  field: string;
  newValue: string;
  reason: string;
  oldValue: string | null;
  pendingForField: boolean;
}): string | null {
  if (input.closed) return "This application is closed.";
  if (input.applicationStatus === "REGISTERED")
    return "You are already enrolled. Ask the registrar to change your records.";
  const bad = validateCorrection(input.field, input.newValue);
  if (bad) return bad;
  if (
    normaliseValue(input.field, input.newValue) ===
    normaliseValue(input.field, input.oldValue ?? "")
  )
    return "That is already what is on your application.";
  if (input.pendingForField) return "You already have a pending correction for this detail.";
  if (input.reason.trim().length < 5) return "Say why it needs correcting.";
  return null;
}
