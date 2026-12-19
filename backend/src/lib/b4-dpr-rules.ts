// B4 data protection rules (pure, no database): DPR-033 retention exceptions, DPR-042 notification assessment, DPR-049 contract checks.
export const DAY = 86_400_000;
export const LEGAL_BASES = [
  "legal_claim",
  "regulatory_request",
  "audit",
  "public_interest_archive",
  "contract_dispute",
  "other",
] as const;
export const NEEDS_REFERENCE = ["legal_claim", "regulatory_request", "audit"];
export const MAX_EXCEPTION_DAYS = 730;

// ---------- DPR-033 retention exceptions ----------
export type ExceptionInput = {
  recordClass: string;
  scopeNote: string;
  reason: string;
  legalBasis: string;
  reference?: string | null;
  proposedUntil: Date;
  reviewEveryDays: number;
};
export function exceptionProblem(i: ExceptionInput, now: Date): string | null {
  if (!i.recordClass.trim()) return "Choose the record class this exception covers.";
  if (i.scopeNote.trim().length < 10)
    return "Say which records or people are covered (at least 10 characters).";
  if (i.reason.trim().length < 20) return "Give the reason in at least 20 characters.";
  if (!(LEGAL_BASES as readonly string[]).includes(i.legalBasis))
    return "Choose a legal basis from the list.";
  if (NEEDS_REFERENCE.includes(i.legalBasis) && !(i.reference ?? "").trim())
    return "This basis needs a case, request or audit reference.";
  if (!(i.proposedUntil.getTime() > now.getTime())) return "The end date must be in the future.";
  if (i.proposedUntil.getTime() - now.getTime() > MAX_EXCEPTION_DAYS * DAY)
    return `An exception cannot run longer than ${MAX_EXCEPTION_DAYS} days. Renew it when it ends.`;
  if (i.reviewEveryDays < 30 || i.reviewEveryDays > 180) return "Review every 30 to 180 days.";
  return null;
}
export const nextReview = (from: Date, everyDays: number, until: Date) =>
  new Date(Math.min(from.getTime() + everyDays * DAY, until.getTime()));
export type ExState = { status: string; proposedUntil: Date; nextReviewAt: Date };
/** What the desk shows for an exception: active, review_due, lapsed (past end date and still approved), or the stored status. */
export function exceptionState(e: ExState, now: Date): "active" | "review_due" | "lapsed" | string {
  if (e.status !== "approved") return e.status;
  if (e.proposedUntil.getTime() < now.getTime()) return "lapsed";
  if (e.nextReviewAt.getTime() <= now.getTime()) return "review_due";
  return "active";
}
const MOVES: Record<string, string[]> = {
  requested: ["approved", "rejected"],
  approved: ["released", "revoked", "expired"],
  rejected: [],
  released: [],
  revoked: [],
  expired: [],
};
export const canMove = (from: string, to: string) => (MOVES[from] ?? []).includes(to);
/** Maker-checker: the person who asked cannot approve. */
export const selfApproval = (requestedById: string, actorId: string) => requestedById === actorId;
/** True when the retention job must keep a record of this class (an approved, un-lapsed exception covers it). */
export function holdsRecordClass(
  list: (ExState & { recordClass: string })[],
  recordClass: string,
  now: Date,
) {
  return list.some(
    (e) =>
      e.recordClass === recordClass &&
      e.status === "approved" &&
      e.proposedUntil.getTime() >= now.getTime(),
  );
}

// ---------- DPR-042 data-subject notification assessment ----------
export const SENSITIVE = [
  "health",
  "identity",
  "financial",
  "biometric",
  "children",
  "disciplinary",
  "religion",
  "ethnicity",
];
export type Factors = {
  encrypted: boolean;
  exfiltrated: boolean;
  sensitive: boolean;
  childrenInvolved: boolean;
  publiclyExposed: boolean;
  malicious: boolean;
  mitigated: boolean;
  recoverable: boolean;
};
export const ODPC_HOURS = 72;
export const odpcDeadline = (discoveredAt: Date) =>
  new Date(discoveredAt.getTime() + ODPC_HOURS * 3_600_000);
export type Scored = {
  score: number;
  recommendation:
    | "notify_subjects"
    | "notify_odpc_only"
    | "no_notification"
    | "need_more_information";
  reasons: string[];
};
export function scoreAssessment(f: Factors, categories: string[], totalSubjects: number): Scored {
  if (!categories.length || totalSubjects <= 0)
    return {
      score: 0,
      recommendation: "need_more_information",
      reasons: [
        "List the data categories and how many people are affected before a recommendation can be made.",
      ],
    };
  const reasons: string[] = [];
  let s = 0;
  const add = (n: number, why: string) => {
    s += n;
    reasons.push(`${n > 0 ? "+" : ""}${n} ${why}`);
  };
  if (!f.encrypted) add(3, "data was not encrypted");
  if (f.exfiltrated) add(3, "data left our control");
  if (f.sensitive || categories.some((c) => SENSITIVE.includes(c)))
    add(3, "sensitive categories involved");
  if (f.childrenInvolved || categories.includes("children")) add(2, "children's data involved");
  if (f.publiclyExposed) add(3, "data was publicly exposed");
  if (f.malicious) add(2, "the cause was malicious");
  if (totalSubjects >= 1000) add(3, "1,000 or more people affected");
  else if (totalSubjects >= 100) add(2, "100 or more people affected");
  else if (totalSubjects >= 10) add(1, "10 or more people affected");
  if (f.mitigated) add(-3, "risk was mitigated (for example credentials reset, copies recovered)");
  if (f.recoverable) add(-1, "the data can be recovered");
  const recommendation =
    s >= 8 ? "notify_subjects" : s >= 4 ? "notify_odpc_only" : "no_notification";
  return { score: Math.max(0, s), recommendation, reasons };
}
export function decisionProblem(
  decision: string,
  rationale: string,
  recommended: string,
): string | null {
  if (!["notify_subjects", "notify_odpc_only", "no_notification"].includes(decision))
    return "Choose one of the three outcomes.";
  const rank: Record<string, number> = {
    no_notification: 0,
    notify_odpc_only: 1,
    notify_subjects: 2,
  };
  if (rationale.trim().length < (rank[decision] < (rank[recommended] ?? 0) ? 40 : 15))
    return rank[decision] < (rank[recommended] ?? 0)
      ? "You chose less than the recommendation. Explain why in at least 40 characters."
      : "Give a short rationale.";
  return null;
}
export type Clock = { hoursLeft: number; state: "met" | "overdue" | "due_soon" | "open" };
export function odpcClock(deadline: Date, notifiedAt: Date | null, now: Date): Clock {
  const hoursLeft =
    Math.round(((deadline.getTime() - (notifiedAt ?? now).getTime()) / 3_600_000) * 10) / 10;
  if (notifiedAt)
    return { hoursLeft, state: notifiedAt.getTime() <= deadline.getTime() ? "met" : "overdue" };
  return { hoursLeft, state: hoursLeft < 0 ? "overdue" : hoursLeft <= 24 ? "due_soon" : "open" };
}
export function subjectNoticeDraft(a: {
  title: string;
  discoveredAt: Date;
  dataCategories: string[];
  contact: string;
}) {
  return [
    `Subject: Notice of a personal data incident: ${a.title}`,
    "",
    `We are writing to tell you about an incident we discovered on ${a.discoveredAt.toISOString().slice(0, 10)} that may involve your personal data.`,
    `The kinds of data involved: ${a.dataCategories.join(", ") || "to be confirmed"}.`,
    "What we have done: we contained the incident, started an investigation and reported it to the Office of the Data Protection Commissioner.",
    "What you can do: be careful with unexpected messages that mention your account or records, and change your password if you use it elsewhere.",
    `If you have questions, or want to exercise your rights under the Data Protection Act, 2019, contact ${a.contact}.`,
  ].join("\n");
}

// ---------- DPR-049 contract renewal and termination ----------
export type CheckItem = {
  key: string;
  label: string;
  mandatory: boolean;
  state: "pending" | "pass" | "fail" | "na";
  note?: string;
  by?: string;
  at?: string;
};
const T = (key: string, label: string, mandatory = true): CheckItem => ({
  key,
  label,
  mandatory,
  state: "pending",
});
export const TEMPLATES: Record<"renewal" | "termination", CheckItem[]> = {
  renewal: [
    T("scope_unchanged", "Processing scope and purposes still match what the contract describes"),
    T(
      "security_evidence",
      "Current evidence of security measures (certificate, audit report or questionnaire)",
    ),
    T(
      "breach_clause",
      "Contract requires the processor to tell us of a breach without undue delay",
    ),
    T("subprocessors", "Sub-processors are listed and approved"),
    T("audit_rights", "We keep the right to audit or to receive audit reports"),
    T("transfer_safeguards", "Safeguards recorded for any transfer outside Kenya"),
    T("deletion_clause", "Contract says what happens to data when it ends"),
    T("performance", "Service performance and complaints reviewed", false),
  ],
  termination: [
    T("instruction_sent", "Written instruction sent: return or delete all personal data"),
    T("data_returned", "Data returned to us in a usable format (or confirmed not needed)"),
    T("deletion_certificate", "Deletion certificate or written confirmation received"),
    T("subprocessors_flowed", "Sub-processors confirmed deleted or returned data"),
    T("access_revoked", "Accounts, API keys and integrations revoked"),
    T("retention_justified", "Any data the processor keeps is justified by law and recorded"),
    T("records_updated", "Processor register and privacy notice updated", false),
  ],
};
export const newItems = (kind: "renewal" | "termination"): CheckItem[] =>
  TEMPLATES[kind].map((i) => ({ ...i }));
export function checkSummary(items: CheckItem[]) {
  const mand = items.filter((i) => i.mandatory);
  const pending = items.filter((i) => i.state === "pending").length;
  const failedMandatory = mand.filter((i) => i.state === "fail");
  const total = items.length;
  return {
    total,
    pending,
    passed: items.filter((i) => i.state === "pass").length,
    failed: items.filter((i) => i.state === "fail").length,
    failedMandatory: failedMandatory.map((i) => i.label),
    complete: pending === 0,
    percent: total ? Math.round(((total - pending) / total) * 100) : 0,
  };
}
export type Completion = {
  kind: "renewal" | "termination";
  outcome: string;
  conditions?: string | null;
  newExpiresOn?: Date | null;
};
export function completionProblem(items: CheckItem[], c: Completion, now: Date): string | null {
  const s = checkSummary(items);
  if (!s.complete)
    return `${s.pending} item(s) are still pending. Mark each pass, fail or not applicable.`;
  if (c.kind === "termination") {
    if (c.outcome !== "terminated")
      return "A termination check ends with the outcome 'terminated'.";
    if (s.failedMandatory.length)
      return `Cannot close termination with failed mandatory items: ${s.failedMandatory.join("; ")}.`;
    return null;
  }
  if (!["renew", "renew_with_conditions", "do_not_renew"].includes(c.outcome))
    return "Choose renew, renew with conditions, or do not renew.";
  if (c.outcome === "renew" && s.failedMandatory.length)
    return `Cannot renew with failed mandatory items: ${s.failedMandatory.join("; ")}. Renew with conditions or do not renew.`;
  if (c.outcome === "renew_with_conditions" && (c.conditions ?? "").trim().length < 20)
    return "State the conditions in at least 20 characters.";
  if (c.outcome !== "do_not_renew") {
    if (!c.newExpiresOn) return "Give the new expiry date.";
    if (c.newExpiresOn.getTime() <= now.getTime())
      return "The new expiry date must be in the future.";
    if (c.newExpiresOn.getTime() - now.getTime() > 3 * 365 * DAY)
      return "A renewal cannot run longer than three years.";
  }
  return null;
}
export const renewalDue = (expiresOn: Date) => new Date(expiresOn.getTime() - 60 * DAY);
export function expiryBand(
  expiresOn: Date | null,
  now: Date,
): "none" | "expired" | "within_30" | "within_90" | "ok" {
  if (!expiresOn) return "none";
  const d = (expiresOn.getTime() - now.getTime()) / DAY;
  return d < 0 ? "expired" : d <= 30 ? "within_30" : d <= 90 ? "within_90" : "ok";
}
export const codeFor = (prefix: string, year: number, n: number) =>
  `${prefix}-${year}-${String(n).padStart(4, "0")}`;
