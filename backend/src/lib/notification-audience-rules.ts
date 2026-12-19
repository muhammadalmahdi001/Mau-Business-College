// A20 (ADM014) — pure rules for notification administration: who may broadcast, how an audience is described,
// and how a delivery is summarised. No prisma/express imports.

export const BROADCAST_ROLES = [
  "REGISTRAR",
  "ADMISSIONS_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ICT_ADMIN",
  "SUPER_ADMIN",
] as const;
export const AUDIENCE_KINDS = ["users", "roles", "course"] as const;
export const AUDIENCE_ROLES = [
  "STUDENT",
  "TRAINER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "REGISTRAR",
  "FINANCE_OFFICER",
  "LIBRARIAN",
  "COUNSELLOR",
  "ALUMNUS",
  "APPLICANT",
] as const;
export const MAX_AUDIENCE = 2000;

export type AudienceInput = {
  kind?: string;
  userIds?: string[];
  roles?: string[];
  courseId?: string;
};

export function mayBroadcast(role: string | null | undefined): boolean {
  return !!role && (BROADCAST_ROLES as readonly string[]).includes(role);
}

/** Returns why the audience is not usable, or null. */
export function audienceProblem(a: AudienceInput): string | null {
  const kind = a.kind ?? "users";
  if (!(AUDIENCE_KINDS as readonly string[]).includes(kind))
    return "Choose who to send to: specific people, a role, or a course.";
  if (kind === "users") {
    const ids = [...new Set((a.userIds ?? []).map((s) => s.trim()).filter(Boolean))];
    if (!ids.length) return "Add at least one recipient.";
    if (ids.length > MAX_AUDIENCE) return `One broadcast reaches at most ${MAX_AUDIENCE} people.`;
  }
  if (kind === "roles") {
    const roles = a.roles ?? [];
    if (!roles.length) return "Pick at least one role.";
    const bad = roles.find((r) => !(AUDIENCE_ROLES as readonly string[]).includes(r));
    if (bad) return `${bad} cannot be broadcast to as a group.`;
  }
  if (kind === "course" && !(a.courseId ?? "").trim()) return "Pick a course.";
  return null;
}

export type DeliveryResult = { sent?: boolean };

export function deliverySummary(
  results: DeliveryResult[],
  skippedByPreference: number,
  inactive = 0,
): {
  delivered: number;
  failed: number;
  skippedByPreference: number;
  inactive: number;
  message: string;
} {
  const delivered = results.filter((r) => r.sent).length;
  const failed = results.length - delivered;
  const parts = [`${delivered} delivered`];
  if (failed) parts.push(`${failed} could not be delivered (kept in their history)`);
  if (skippedByPreference)
    parts.push(`${skippedByPreference} skipped because they switched this channel or category off`);
  if (inactive) parts.push(`${inactive} skipped because the account is inactive`);
  return { delivered, failed, skippedByPreference, inactive, message: parts.join("; ") + "." };
}
