// B6 IAM-032 compromised-account response playbook. Pure: the steps, their order and what closes a case.
export const REASONS = [
  { id: "phishing", label: "The person gave their password to a fake page" },
  { id: "password_reuse", label: "Password found in a breach elsewhere" },
  { id: "unusual_activity", label: "Unusual sign-ins or actions" },
  { id: "lost_device", label: "Lost or stolen phone or laptop" },
  { id: "reported_by_user", label: "The person says someone else is using the account" },
  { id: "other", label: "Something else" },
] as const;
export type Step = {
  id: string;
  label: string;
  auto: boolean;
  needs?: string[];
  privilegedOnly?: boolean;
};
export const STEPS: Step[] = [
  { id: "contain", label: "Lock the account and end every session", auto: true },
  {
    id: "review_activity",
    label: "Review what the account did in the last 14 days",
    auto: true,
    needs: ["contain"],
  },
  {
    id: "check_privileged",
    label: "Check whether the account changed roles, grades, money or other people's access",
    auto: false,
    needs: ["review_activity"],
  },
  {
    id: "notify_owner",
    label: "Tell the person, by phone or in person, not only by email",
    auto: false,
    needs: ["contain"],
  },
  {
    id: "rotate",
    label: "Reset the password and require a change at next sign-in",
    auto: true,
    needs: ["contain"],
  },
  {
    id: "mfa",
    label: "Check two-step sign-in is on for this account",
    auto: false,
    needs: ["rotate"],
    privilegedOnly: true,
  },
  {
    id: "restore",
    label: "Re-open the account",
    auto: true,
    needs: ["rotate", "notify_owner", "review_activity"],
  },
];
export const PRIVILEGED = new Set([
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "HR_OFFICER",
  "ICT_ADMIN",
  "EXAMINATION_OFFICER",
  "ADMISSIONS_OFFICER",
]);
export type Done = { id: string; doneAt: string; doneById: string; note: string };
export const stepsFor = (role: string) =>
  STEPS.filter((s) => !s.privilegedOnly || PRIVILEGED.has(role));
export const doneIds = (d: Done[]) => new Set(d.map((x) => x.id));
export function stepProblem(id: string, role: string, done: Done[]): string | null {
  const s = stepsFor(role).find((x) => x.id === id);
  if (!s) return "That step does not apply to this case.";
  if (doneIds(done).has(id)) return "That step is already done.";
  const missing = (s.needs ?? []).filter(
    (n) => stepsFor(role).some((x) => x.id === n) && !doneIds(done).has(n),
  );
  return missing.length
    ? `Do this first: ${missing.map((m) => STEPS.find((x) => x.id === m)!.label).join("; ")}.`
    : null;
}
export const progress = (role: string, done: Done[]) => {
  const all = stepsFor(role);
  const d = doneIds(done);
  return {
    done: all.filter((s) => d.has(s.id)).length,
    total: all.length,
    next:
      all.find(
        (s) =>
          !d.has(s.id) && (s.needs ?? []).every((n) => d.has(n) || !all.some((x) => x.id === n)),
      )?.id ?? null,
  };
};
export const closeProblem = (role: string, done: Done[], lessons: string) => {
  const p = progress(role, done);
  return p.done < p.total
    ? "Finish every step before closing the case."
    : lessons.trim().length < 30
      ? "Write what was learned (30 characters or more)."
      : null;
};
/** Actions that matter in the review: counts by kind from audit action names. */
export const summariseActions = (rows: { action: string }[]) => {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = r.action
      .replace(/^B2_GOV_/, "")
      .split("_")
      .slice(0, 3)
      .join(" ")
      .toLowerCase();
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([action, n]) => ({ action, n }));
};
export const SENSITIVE_RE =
  /GRADE|MARK|ROLE|PERMISSION|PAYMENT|REFUND|WAIVER|PASSWORD|EXPORT|DELETE|APPROV/i;
