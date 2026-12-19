// B3 HRM-028 — pure data-minimisation policy for personnel records: which role sees which field, and what a record may hold.
export type FieldKey =
  | "fullName"
  | "staffNumber"
  | "department"
  | "title"
  | "photoUrl"
  | "email"
  | "nationalIdNo"
  | "hireDate"
  | "contractType";
export type FieldPolicy = {
  key: FieldKey;
  label: string;
  why: string;
  roles: readonly string[] | "everyone-with-access";
};

const HR = ["HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
const HR_STRICT = ["HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"] as const;
const DIRECTORY = [...HR, "ICT_ADMIN", "DEPARTMENT_HEAD", "REGISTRAR", "AUDITOR"] as const;

export const FIELD_POLICY: FieldPolicy[] = [
  {
    key: "fullName",
    label: "Full name",
    why: "Needed to identify the person in any staff list.",
    roles: DIRECTORY,
  },
  {
    key: "staffNumber",
    label: "Staff number",
    why: "Needed to match payroll and attendance.",
    roles: DIRECTORY,
  },
  {
    key: "department",
    label: "Department",
    why: "Needed to route work and approvals.",
    roles: DIRECTORY,
  },
  {
    key: "title",
    label: "Job title",
    why: "Needed to show who holds which post.",
    roles: DIRECTORY,
  },
  { key: "photoUrl", label: "Photo", why: "Staff identity card only.", roles: DIRECTORY },
  {
    key: "email",
    label: "E-mail address",
    why: "Needed to manage the person's account.",
    roles: DIRECTORY,
  },
  {
    key: "nationalIdNo",
    label: "National ID number",
    why: "Statutory returns and identity checks only.",
    roles: HR_STRICT,
  },
  {
    key: "hireDate",
    label: "Hire date",
    why: "Service length, leave and notice calculations.",
    roles: HR,
  },
  {
    key: "contractType",
    label: "Contract type",
    why: "Leave, notice and renewal rules.",
    roles: HR,
  },
];

export const canSeeField = (role: string, key: FieldKey): boolean => {
  const p = FIELD_POLICY.find((f) => f.key === key);
  return !!p && p.roles !== "everyone-with-access" && p.roles.includes(role);
};

/** Remove every field the role may not see. Unknown keys are dropped as well, so a new column is hidden by default. */
export function maskRecord<T extends Record<string, unknown>>(
  role: string,
  rec: T,
  passthrough: readonly string[] = ["id", "userId", "user", "profileType", "createdAt"],
): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (passthrough.includes(k)) out[k] = v;
    else if (FIELD_POLICY.some((f) => f.key === k)) {
      if (canSeeField(role, k as FieldKey)) out[k] = v;
    }
  }
  return out as Partial<T>;
}

export const hiddenFor = (role: string): string[] =>
  FIELD_POLICY.filter((f) => !canSeeField(role, f.key)).map((f) => f.label);

export type StaffLike = {
  id: string;
  fullName: string;
  department: string | null;
  title: string | null;
  nationalIdNo: string | null;
  hireDate: Date | null;
  contractType: string | null;
  photoUrl: string | null;
};
export type Finding = {
  fingerprint: string;
  userId: string | null;
  kind:
    | "bad_national_id"
    | "future_hire_date"
    | "missing_department"
    | "id_on_trainer_profile"
    | "stale_photo_reference";
  detail: string;
};

/** Records that hold data the policy does not justify, or hold it badly. */
export function auditStaffRecord(s: StaffLike & { userId: string }, now = new Date()): Finding[] {
  const out: Finding[] = [];
  if (s.nationalIdNo && !/^\d{7,9}$/.test(s.nationalIdNo.trim()))
    out.push({
      fingerprint: `${s.userId}:bad_national_id`,
      userId: s.userId,
      kind: "bad_national_id",
      detail: `${s.fullName}: the national ID number is not 7 to 9 digits, so it cannot serve its only purpose (statutory returns).`,
    });
  if (s.hireDate && s.hireDate.getTime() > now.getTime() + 86_400_000 * 90)
    out.push({
      fingerprint: `${s.userId}:future_hire_date`,
      userId: s.userId,
      kind: "future_hire_date",
      detail: `${s.fullName}: the hire date is more than three months in the future.`,
    });
  if (!s.department)
    out.push({
      fingerprint: `${s.userId}:missing_department`,
      userId: s.userId,
      kind: "missing_department",
      detail: `${s.fullName}: no department, so work cannot be routed to this person.`,
    });
  if (s.photoUrl && !/^(https?:\/\/|\/)/.test(s.photoUrl))
    out.push({
      fingerprint: `${s.userId}:stale_photo_reference`,
      userId: s.userId,
      kind: "stale_photo_reference",
      detail: `${s.fullName}: the photo reference is not a usable link.`,
    });
  return out;
}

export const KIND_TEXT: Record<Finding["kind"], string> = {
  bad_national_id: "National ID number is malformed",
  future_hire_date: "Hire date far in the future",
  missing_department: "No department recorded",
  id_on_trainer_profile: "ID held on a trainer profile",
  stale_photo_reference: "Photo link is unusable",
};

export function resolveProblem(status: string, to: string, note: string): string | null {
  if (status !== "open") return "This finding is already closed.";
  if (to !== "resolved" && to !== "accepted") return "Choose resolved or accepted.";
  if (note.trim().length < 10)
    return "Say what was done or why it is acceptable (at least 10 characters).";
  return null;
}
