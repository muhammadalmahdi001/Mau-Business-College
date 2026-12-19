// A15 (SEC041, SEC042, PRV014-016) — pure rules for data-subject requests: which transitions are legal and which
// personal fields staff may correct on a person's behalf. The correction list is deliberately short: identity and
// contact data only. Academic results, fees and audit history are corrected through their own approval workflows.
export type DataRequestStatus = "received" | "in_progress" | "completed" | "rejected";

const NEXT: Record<DataRequestStatus, DataRequestStatus[]> = {
  received: ["in_progress", "completed", "rejected"],
  in_progress: ["completed", "rejected"],
  completed: [],
  rejected: [],
};
export const canTransition = (from: string, to: string): boolean =>
  (NEXT[from as DataRequestStatus] ?? []).includes(to as DataRequestStatus);

export type CorrectableField = {
  key: string;
  model: "Student" | "User";
  label: string;
  max: number;
  pattern?: RegExp;
  patternHint?: string;
};
export const CORRECTABLE_FIELDS: readonly CorrectableField[] = [
  { key: "fullName", model: "Student", label: "Full name", max: 120 },
  { key: "emergencyContactName", model: "Student", label: "Emergency contact name", max: 120 },
  {
    key: "emergencyContactPhone",
    model: "Student",
    label: "Emergency contact phone",
    max: 20,
    pattern: /^\+?[0-9][0-9 ()-]{6,18}$/,
    patternHint: "Use digits, spaces, + ( ) or -.",
  },
  {
    key: "phone",
    model: "User",
    label: "Phone",
    max: 20,
    pattern: /^\+?[0-9][0-9 ()-]{6,18}$/,
    patternHint: "Use digits, spaces, + ( ) or -.",
  },
];

export function validateCorrection(
  field: unknown,
  value: unknown,
): { ok: true; field: CorrectableField; value: string } | { ok: false; message: string } {
  const f = CORRECTABLE_FIELDS.find((x) => x.key === field);
  if (!f)
    return {
      ok: false,
      message: `Only these fields can be corrected here: ${CORRECTABLE_FIELDS.map((x) => x.key).join(", ")}.`,
    };
  if (typeof value !== "string") return { ok: false, message: `${f.label} must be text.` };
  const v = value.replace(/\s+/g, " ").trim();
  if (v.length < 2) return { ok: false, message: `${f.label} is too short.` };
  if (v.length > f.max)
    return { ok: false, message: `${f.label} must be at most ${f.max} characters.` };
  if (f.pattern && !f.pattern.test(v))
    return { ok: false, message: `${f.label} is not valid. ${f.patternHint ?? ""}`.trim() };
  return { ok: true, field: f, value: v };
}

/** Request types a correction can be applied under. */
export const canApplyCorrection = (requestType: string, status: string): boolean =>
  requestType === "correction" && (status === "received" || status === "in_progress");
