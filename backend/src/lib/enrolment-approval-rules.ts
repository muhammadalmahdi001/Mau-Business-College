// A18 (ENR005) — enrolment approval. Pure rules; the database side is enrolment-approval-service.ts.
export const APPROVERS = ["REGISTRAR", "PROGRAMME_COORDINATOR", "SUPER_ADMIN"] as const;
export const mayDecide = (role: string) => (APPROVERS as readonly string[]).includes(role);
export const mayRequestForOthers = (role: string) =>
  ["REGISTRAR", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "SUPER_ADMIN"].includes(role);
export const REQUEST_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export const SEMESTER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 \-\/]{1,29}$/;

export function requestProblem(
  i: { semester: string; reason?: string | null },
  existingPending: number,
): string | null {
  if (!SEMESTER_PATTERN.test(i.semester.trim())) return "Give the semester, for example 2026/1.";
  if ((i.reason ?? "").length > 1000) return "The reason is too long.";
  if (existingPending > 0)
    return "There is already a pending request for this unit. Wait for it to be decided.";
  return null;
}

export function decisionProblem(
  r: { status: string; studentId: string },
  actor: { id: string; role: string; studentId?: string | null },
  decision: "approve" | "reject",
  note?: string | null,
): string | null {
  if (!mayDecide(actor.role))
    return "Only the registrar or a programme coordinator can decide enrolment requests.";
  if (r.status !== "pending") return `This request is already ${r.status}.`;
  if (decision === "reject" && (note ?? "").trim().length < 5)
    return "Say why the request is rejected, so the student can act on it.";
  return null;
}

export function cancelProblem(
  r: { status: string; requestedById: string },
  actor: { id: string; role: string },
): string | null {
  if (r.status !== "pending") return `This request is already ${r.status}.`;
  if (r.requestedById !== actor.id && !mayDecide(actor.role))
    return "Only the person who made the request can cancel it.";
  return null;
}
