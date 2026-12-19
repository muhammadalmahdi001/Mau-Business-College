// A34 QA027 — curriculum change approval: a change to a unit (title, semester, credits, prerequisites, outcomes) goes through request → coordinator → QA officer → principal. When the institution turns the requirement on (setting qa.changeApproval.curriculum), PATCH /curriculum/units/:id refuses a change without an approved request.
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

type Actor = { id: string; role: string };
const loadUnit = async (id: string) =>
  (await prisma.unit.findUnique({ where: { id } })) ?? fail(404, "Unit not found.");
export async function requestUnitChange(
  unitId: string,
  input: { title: string; summary: string; proposal: Record<string, unknown>; steps?: unknown },
  actor: Actor,
) {
  await loadUnit(unitId);
  return requestChange("curriculum", unitId, input, actor);
}
export const decideUnitChange = (id: string, outcome: string, note: string | null, actor: Actor) =>
  decideChange(id, outcome, note, actor, "curriculum");
export const cancelUnitChange = (id: string, actor: Actor) => cancelChange(id, actor, "curriculum");
export const unitChanges = (filter: { subjectId?: string; status?: string }) =>
  listChanges("curriculum", filter);
/** Hook for PATCH /curriculum/units/:id — returns the approval to consume after the update, or null. */
export async function gateUnitChange(
  unitId: string,
  patch: Record<string, unknown>,
  approvalId?: string | null,
) {
  const u = await loadUnit(unitId);
  return gate("curriculum", unitId, u as unknown as Record<string, unknown>, patch, approvalId);
}
export const markUnitChangeApplied = consume;
/** Applies an approved request directly (for the requester who has no other way to edit the unit). */
export async function applyUnitChange(approvalId: string, actor: Actor) {
  const a = await prisma.changeApproval.findUnique({ where: { id: approvalId } });
  if (!a || a.subjectType !== "curriculum") return fail(404, "Change request not found.");
  const patch = Object.fromEntries(
    Object.entries(a.proposal as Record<string, unknown>).filter(([k]) =>
      CHANGE_FIELDS.curriculum.includes(k),
    ),
  );
  const id = await gateUnitChange(a.subjectId, patch, approvalId);
  const unit = await prisma.unit.update({ where: { id: a.subjectId }, data: patch as never });
  await prisma.programme.update({
    where: { id: unit.programmeId },
    data: { version: { increment: 1 } },
  });
  await consume(id ?? approvalId, actor);
  await audit(actor.id, "CURRICULUM_UNIT_CHANGED", "Unit", unit.id, {
    viaApproval: approvalId,
    changes: patch,
  });
  return unit;
}
