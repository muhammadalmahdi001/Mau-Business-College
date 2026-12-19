// A34 QA028 — assessment change approval: once an assessment is published, changing marks, duration, attempts, dates or visibility needs an approved request (when qa.changeApproval.assessment is on). updateAssessment() enforces it.
import { prisma } from "./prisma.js";
import {
  consume,
  decideChange,
  gate,
  listChanges,
  requestChange,
  cancelChange,
} from "./change-approval-core.js";
import { fail } from "./a34-kit.js";
import { updateAssessment } from "./exam-service.js";

type Actor = { id: string; role: string };
const loadAssessment = async (id: string) =>
  (await prisma.assessment.findUnique({ where: { id } })) ?? fail(404, "Assessment not found.");
export async function requestAssessmentChange(
  assessmentId: string,
  input: { title: string; summary: string; proposal: Record<string, unknown>; steps?: unknown },
  actor: Actor,
) {
  const a = await loadAssessment(assessmentId);
  if (a.isDraft)
    fail(409, "A draft assessment can be edited freely; approval is for published assessments.");
  return requestChange("assessment", assessmentId, input, actor);
}
export const decideAssessmentChange = (
  id: string,
  outcome: string,
  note: string | null,
  actor: Actor,
) => decideChange(id, outcome, note, actor, "assessment");
export const cancelAssessmentChange = (id: string, actor: Actor) =>
  cancelChange(id, actor, "assessment");
export const assessmentChanges = (filter: { subjectId?: string; status?: string }) =>
  listChanges("assessment", filter);
/** Hook for updateAssessment: published assessments only. Returns the approval to consume after saving. */
export async function gateAssessmentChange(
  assessmentId: string,
  patch: Record<string, unknown>,
  approvalId?: string | null,
) {
  const a = await loadAssessment(assessmentId);
  if (a.isDraft) return null;
  return gate(
    "assessment",
    assessmentId,
    a as unknown as Record<string, unknown>,
    patch,
    approvalId,
  );
}
export const markAssessmentChangeApplied = consume;
/** Applies an approved request through the normal update path (so every other rule still applies). */
export async function applyAssessmentChange(approvalId: string, actor: Actor) {
  const a = await prisma.changeApproval.findUnique({ where: { id: approvalId } });
  if (!a || a.subjectType !== "assessment") return fail(404, "Change request not found.");
  return updateAssessment(actor, a.subjectId, {
    ...(a.proposal as object),
    changeApprovalId: approvalId,
  } as never);
}
