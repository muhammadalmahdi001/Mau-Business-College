// A34 QA029 — course revision approval: a new revision of a course (description, capacity, dates, policies …) or the restore of an earlier one needs an approved request when qa.changeApproval.course is on. Applying it records the course revision with the approval id in its note.
import { prisma } from "./prisma.js";
import {
  consume,
  decideChange,
  gate,
  listChanges,
  requestChange,
  cancelChange,
} from "./change-approval-core.js";
import { fail, audit } from "./a34-kit.js";
import { CHANGE_FIELDS } from "./a34-qa-rules.js";
import { recordRevision } from "./course-ops.js";

type Actor = { id: string; role: string };
const loadCourse = async (id: string) =>
  (await prisma.course.findUnique({ where: { id } })) ?? fail(404, "Course not found.");
export async function requestCourseRevision(
  courseId: string,
  input: { title: string; summary: string; proposal: Record<string, unknown>; steps?: unknown },
  actor: Actor,
) {
  const c = await loadCourse(courseId);
  if (c.archivedAt) fail(409, "An archived course can't be revised.");
  return requestChange("course", courseId, input, actor);
}
export const decideCourseRevision = (
  id: string,
  outcome: string,
  note: string | null,
  actor: Actor,
) => decideChange(id, outcome, note, actor, "course");
export const cancelCourseRevision = (id: string, actor: Actor) => cancelChange(id, actor, "course");
export const courseRevisionRequests = (filter: { subjectId?: string; status?: string }) =>
  listChanges("course", filter);
/** Hook for the restore-revision route (and applyCourseRevision): returns the approval to consume after the change. */
export async function gateCourseRevision(
  courseId: string,
  patch: Record<string, unknown>,
  approvalId?: string | null,
) {
  const c = await loadCourse(courseId);
  return gate("course", courseId, c as unknown as Record<string, unknown>, patch, approvalId);
}
export const markCourseRevisionApplied = consume;
export async function applyCourseRevision(approvalId: string, actor: Actor) {
  const a = await prisma.changeApproval.findUnique({ where: { id: approvalId } });
  if (!a || a.subjectType !== "course") return fail(404, "Change request not found.");
  const course = await loadCourse(a.subjectId);
  const patch = Object.fromEntries(
    Object.entries(a.proposal as Record<string, unknown>).filter(
      ([k]) => CHANGE_FIELDS.course.includes(k) && k !== "revision",
    ),
  );
  const dated = Object.fromEntries(
    Object.entries(patch).map(([k, v]) => [
      k,
      ["startDate", "endDate"].includes(k) && typeof v === "string" ? new Date(v) : v,
    ]),
  );
  const id = await gateCourseRevision(a.subjectId, dated, approvalId);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of Object.keys(dated))
    changes[k] = { from: (course as unknown as Record<string, unknown>)[k] ?? null, to: dated[k] };
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.course.update({ where: { id: a.subjectId }, data: dated as never });
    await recordRevision(tx as never, {
      courseId: a.subjectId,
      action: "UPDATED",
      userId: actor.id,
      changes,
      note: `Approved change ${approvalId}: ${a.title}`,
    });
    return u;
  });
  await consume(id ?? approvalId, actor);
  await audit(actor.id, "COURSE_REVISION_APPROVED_APPLIED", "Course", a.subjectId, { approvalId });
  return updated;
}
