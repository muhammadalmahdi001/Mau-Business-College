// B7 QMS-029 audit closure verification: who may verify, which method fits the severity, when an audit may close. Pure.

export const METHODS = [
  { id: "document_review", label: "Read the evidence", for: ["minor"] },
  { id: "interview", label: "Interview the people involved", for: ["minor", "major"] },
  { id: "re_inspection", label: "Go back and inspect again", for: ["minor", "major", "critical"] },
  { id: "re_test", label: "Re-test the control", for: ["major", "critical"] },
] as const;
export const VERDICTS = [
  { id: "verified", label: "Fixed and working" },
  { id: "partly", label: "Partly fixed" },
  { id: "not_effective", label: "Not effective" },
] as const;

export function methodAllowed(method: string, severity: string) {
  const m = METHODS.find((x) => x.id === method);
  return !!m && (m.for as readonly string[]).includes(severity);
}
/** The verifier must be independent: not the auditor, not the person who resolved the finding, not the requester. */
export function independence(i: {
  verifierId: string;
  auditorId: string;
  resolvedById: string | null;
  requestedById: string;
  actionOwnerIds: string[];
}): string | null {
  if (i.verifierId === i.auditorId)
    return "The auditor who raised the finding cannot verify the closure.";
  if (i.resolvedById && i.verifierId === i.resolvedById)
    return "The person who resolved the finding cannot verify it.";
  if (i.actionOwnerIds.includes(i.verifierId))
    return "An owner of the corrective action cannot verify it.";
  return null;
}
export function requestProblem(i: {
  severity: string;
  method: string;
  evidenceUrl: string | null;
  status: string;
}) {
  if (i.status !== "resolved") return "Only a resolved finding can be sent for verification.";
  if (!methodAllowed(i.method, i.severity))
    return `A ${i.severity} finding cannot be verified by that method. Choose a stronger one.`;
  if (!i.evidenceUrl && i.method === "document_review")
    return "Attach evidence to the finding before a document review.";
  return null;
}
export function completeProblem(i: {
  verdict: string;
  checked: string;
  note: string;
  severity: string;
}) {
  if (!VERDICTS.some((v) => v.id === i.verdict)) return "Choose the verdict.";
  if (i.checked.trim().length < 20) return "Say what you looked at in at least 20 characters.";
  if (i.verdict !== "verified" && i.note.trim().length < 30)
    return "Explain what is still wrong in at least 30 characters.";
  if (i.severity === "critical" && i.note.trim().length < 20)
    return "A critical finding needs a written conclusion of at least 20 characters.";
  return null;
}
/** An audit can be closed only when every finding has a final verified verdict. */
export function closure(findings: { id: string; status: string; latest: string | null }[]) {
  const waiting = findings.filter((f) => f.status !== "resolved" || f.latest !== "verified");
  return {
    canClose: findings.length > 0 && waiting.length === 0,
    waiting: waiting.map((f) => f.id),
  };
}
export const reopenNote = (verdict: string) =>
  verdict === "not_effective"
    ? "reopened: the fix was not effective"
    : verdict === "partly"
      ? "returned: partly fixed"
      : "verified";
export function ageDays(from: Date, now: Date) {
  return Math.floor((now.getTime() - from.getTime()) / 86_400_000);
}
export const SLA_DAYS: Record<string, number> = { critical: 7, major: 14, minor: 30 };
export const overdue = (severity: string, requestedAt: Date, now: Date) =>
  ageDays(requestedAt, now) > (SLA_DAYS[severity] ?? 30);
