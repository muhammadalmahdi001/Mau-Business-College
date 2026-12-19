// A34 QA013 — accessibility review workflow: reviewer records findings (minor/major/blocker) → owner fixes → reviewer re-verifies; approval is refused while a major or blocker finding is open.
import { prisma } from "./prisma.js";
import {
  canCloseAccessibility,
  findingsProblem,
  openFindings,
  type Finding,
} from "./a34-qa-rules.js";
import { audit, fail, notify } from "./a34-kit.js";
import { decideReview, loadSubject, reviewOf } from "./qa-review-core.js";

type Actor = { id: string; role: string };
export async function submitAccessibilityReview(
  reviewId: string,
  input: { checklist: Record<string, boolean>; findings: Finding[]; note?: string | null },
  actor: Actor,
) {
  const out = await decideReview("accessibility", reviewId, actor.id, {
    checklist: input.checklist,
    findings: input.findings.map((f) => ({ ...f, status: f.status ?? "open" })),
    note: input.note ?? null,
  });
  await audit(actor.id, "QA_ACCESSIBILITY_REVIEWED", "QaReview", reviewId, {
    outcome: out.review.outcome,
    open: openFindings(input.findings).length,
  });
  return { ...out, openFindings: openFindings(input.findings).length };
}
/** The owner (or a QA officer) marks a finding fixed, or accepts it with a reason; the reviewer then re-verifies. */
export async function resolveFinding(
  reviewId: string,
  index: number,
  status: "fixed" | "accepted",
  note: string,
  actor: Actor,
) {
  const r = await reviewOf(reviewId);
  if (r.kind !== "accessibility") fail(409, "That is not an accessibility review.");
  if (r.status !== "changes_requested")
    fail(409, "Findings can be resolved only on a review that asked for changes.");
  const subject = await loadSubject(r.subjectType, r.subjectId);
  if (
    !(
      subject.ownerId === actor.id ||
      [
        "QA_OFFICER",
        "SUPER_ADMIN",
        "PRINCIPAL",
        "DEPARTMENT_HEAD",
        "PROGRAMME_COORDINATOR",
        "TRAINER",
      ].includes(actor.role)
    )
  )
    fail(403, "Only the owner of the item or a QA officer can resolve findings.");
  const f = (Array.isArray(r.findings) ? (r.findings as Finding[]) : []).map((x) => ({ ...x }));
  if (!f[index]) return fail(404, "Finding not found.");
  if (
    f[index].severity !== "minor" &&
    status === "accepted" &&
    !["QA_OFFICER", "SUPER_ADMIN", "PRINCIPAL"].includes(actor.role)
  )
    fail(403, "Only a QA officer can accept a major or blocker finding without a fix.");
  if (note.trim().length < 5) fail(400, "Say what was done.");
  f[index] = {
    ...f[index],
    status,
    detail: `${f[index].detail ? f[index].detail + " | " : ""}${note.trim()}`,
  };
  const bad = findingsProblem(f);
  if (bad) fail(400, bad);
  const row = await prisma.qaReview.update({
    where: { id: r.id },
    data: { findings: f as unknown as object },
  });
  await notify(
    r.reviewerId,
    "Accessibility finding addressed",
    `${subject.title}: ${f[index].item} — ${status}`,
  );
  await audit(actor.id, "QA_ACCESSIBILITY_FINDING_RESOLVED", "QaReview", r.id, { index, status });
  return {
    review: row,
    canReverify: canCloseAccessibility(f).ok,
    remainingOpen: openFindings(f).length,
  };
}
/** The reviewer confirms every blocking finding is dealt with and closes the review as approved. */
export async function reverify(reviewId: string, actor: Actor) {
  const r = await reviewOf(reviewId);
  if (r.kind !== "accessibility" || r.status !== "changes_requested")
    fail(409, "Only an accessibility review that asked for changes can be re-verified.");
  if (r.reviewerId !== actor.id) fail(403, "Only the reviewer can re-verify.");
  const c = canCloseAccessibility(Array.isArray(r.findings) ? (r.findings as Finding[]) : []);
  if (!c.ok) fail(409, `${c.blocking.length} major or blocker finding(s) are still open.`);
  const row = await prisma.qaReview.update({
    where: { id: r.id },
    data: { status: "approved", outcome: "approved", decidedAt: new Date() },
  });
  await audit(actor.id, "QA_ACCESSIBILITY_REVERIFIED", "QaReview", r.id);
  return row;
}
export async function accessibilityBacklog(limit = 100) {
  return prisma.qaReview.findMany({
    where: { kind: "accessibility", status: "changes_requested" },
    orderBy: { decidedAt: "asc" },
    take: limit,
    select: { id: true, subjectType: true, subjectId: true, findings: true, decidedAt: true },
  });
}
