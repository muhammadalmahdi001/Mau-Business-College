// B2 workflow engine — shared helpers for the wf-* services.
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { parseSettings, type WorkflowSettings } from "./workflow-config-rules.js";
import { parseRequiredEvidence } from "./wf-engine-guard-rules.js";
import type { VersionStage } from "./wf-versioning-rules.js";

export type Actor = { id: string; role: string };
export const WF_ADMIN_ROLES = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
export const isWfAdmin = (role: string) => (WF_ADMIN_ROLES as readonly string[]).includes(role);

export function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

export const instanceInclude = {
  definition: { include: { stages: { orderBy: { order: "asc" as const } } } },
} satisfies Prisma.WorkflowInstanceInclude;

export type InstanceWithDef = Prisma.WorkflowInstanceGetPayload<{
  include: typeof instanceInclude;
}>;
export type StageRow = InstanceWithDef["definition"]["stages"][number];

export const toNum = (d: unknown): number | null =>
  d === null || d === undefined ? null : Number(d);

export async function loadInstance(id: string): Promise<InstanceWithDef> {
  const inst = await prisma.workflowInstance.findUnique({
    where: { id },
    include: instanceInclude,
  });
  if (!inst) fail(404, "Workflow request not found.");
  return inst;
}

export function settingsOf(inst: InstanceWithDef): WorkflowSettings {
  return parseSettings(inst.definition.settings);
}

/** Stage rows in the shape the pure rules expect (numbers instead of Decimals). */
export function ruleStages(
  stages: StageRow[],
  approversByStage?: Map<string, string[]>,
): (VersionStage & { id: string })[] {
  return stages.map((s) => ({
    id: s.id,
    order: s.order,
    name: s.name,
    approverRole: s.approverRole as string,
    minAmount: toNum(s.minAmount),
    maxAmount: toNum(s.maxAmount),
    dueInHours: s.dueInHours,
    escalateAfterHours: s.escalateAfterHours,
    escalateToRole: (s.escalateToRole as string | null) ?? null,
    allowResubmit: s.allowResubmit,
    requireDistinctActor: s.requireDistinctActor,
    requiredEvidence: parseRequiredEvidence(s.requiredEvidence),
    approverUserIds: approversByStage?.get(s.id) ?? [],
  }));
}

export async function approversByStage(stageIds: string[]): Promise<Map<string, string[]>> {
  const rows = stageIds.length
    ? await prisma.wfStageApprover.findMany({ where: { stageId: { in: stageIds } } })
    : [];
  const map = new Map<string, string[]>();
  for (const r of rows) map.set(r.stageId, [...(map.get(r.stageId) ?? []), r.userId]);
  return map;
}

/** Display names for user ids: staff or trainer full name, otherwise the email. */
export async function nameMap(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  const out = new Map<string, string>();
  if (!unique.length) return out;
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: {
      id: true,
      email: true,
      staff: { select: { fullName: true } },
      trainer: { select: { fullName: true } },
    },
  });
  for (const u of users) out.set(u.id, u.staff?.fullName ?? u.trainer?.fullName ?? u.email);
  return out;
}

export async function notifyUsers(userIds: string[], title: string, body: string): Promise<number> {
  const unique = [...new Set(userIds)];
  let sent = 0;
  for (const userId of unique) {
    const ok = await prisma.notification
      .create({ data: { userId, channel: "in_app", title, body, sentAt: new Date() } })
      .then(() => true)
      .catch(() => false);
    if (ok) sent += 1;
  }
  return sent;
}

/** Users who can act at a stage right now: named approvers, or active holders of the approver role. */
export async function approverUserIds(stage: StageRow): Promise<string[]> {
  const named = await prisma.wfStageApprover.findMany({
    where: { stageId: stage.id },
    select: { userId: true },
  });
  if (named.length) return named.map((n) => n.userId);
  const users = await prisma.user.findMany({
    where: { role: stage.approverRole, isActive: true },
    select: { id: true },
    take: 200,
  });
  return users.map((u) => u.id);
}

export async function audit(
  actor: Actor,
  action: string,
  entityId: string,
  metadata: Record<string, unknown>,
) {
  await prisma.auditLog
    .create({
      data: {
        userId: actor.id,
        action: `B2_WF_${action}`,
        entityType: "WorkflowInstance",
        entityId,
        metadata: metadata as Prisma.InputJsonValue,
      },
    })
    .catch(() => null);
}
