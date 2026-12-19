// B3 ROOT-030 — pure rules that spot an approval which did not follow its chain.
export type ChainStage = {
  order: number;
  name: string;
  approverRole: string;
  requireDistinctActor: boolean;
  minAmount: number | null;
  maxAmount: number | null;
  approverUserIds: string[];
  escalateToRole: string | null;
};
export type ChainAction = {
  id: string;
  stageOrder: number;
  action: string;
  actedById: string;
  onBehalfOfId: string | null;
  actedAt: Date;
};
export type ChainInput = {
  instanceId: string;
  title: string;
  status: string;
  startedById: string;
  amount: number | null;
  escalationLevel: number;
  closedAt: Date | null;
  disabledStageOrders: number[];
  stages: ChainStage[];
  actions: ChainAction[];
  roleOf: (userId: string) => string | undefined;
};
export type Finding = {
  fingerprint: string;
  kind: FindingKind;
  severity: "critical" | "high" | "medium";
  detail: string;
  actionId?: string;
  actorId?: string;
};
export type FindingKind =
  | "unauthorised_actor"
  | "self_approval"
  | "skipped_stage"
  | "repeat_approver"
  | "action_after_close"
  | "approved_without_actions"
  | "blocked_attempt";

export const KIND_TEXT: Record<FindingKind, string> = {
  unauthorised_actor: "Decided by someone who was not an approver for that stage",
  self_approval: "Approved by the person who started the request",
  skipped_stage: "A required stage was skipped",
  repeat_approver: "The same person approved two stages that need different people",
  action_after_close: "Action recorded after the request was closed",
  approved_without_actions: "Marked approved with no approval on record",
  blocked_attempt: "An attempt was blocked by the integrity check",
};

const DECIDES = new Set(["approve", "reject"]);
const CLOSED = new Set(["approved", "rejected", "cancelled", "reversed"]);

const stageApplies = (s: ChainStage, amount: number | null) => {
  if (amount === null) return true;
  if (s.minAmount !== null && amount < s.minAmount) return false;
  if (s.maxAmount !== null && amount > s.maxAmount) return false;
  return true;
};

export function analyseChain(i: ChainInput): Finding[] {
  const out: Finding[] = [];
  const add = (f: Omit<Finding, "fingerprint"> & { key: string }) =>
    out.push({
      fingerprint: `${i.instanceId}:${f.kind}:${f.key}`,
      kind: f.kind,
      severity: f.severity,
      detail: f.detail,
      actionId: f.actionId,
      actorId: f.actorId,
    });
  const decisions = i.actions.filter((a) => DECIDES.has(a.action));
  const stageOf = (order: number) => i.stages.find((s) => s.order === order);

  for (const a of decisions) {
    const stage = stageOf(a.stageOrder);
    if (!stage) continue;
    if (
      a.action === "approve" &&
      (a.actedById === i.startedById || a.onBehalfOfId === i.startedById)
    ) {
      add({
        key: a.id,
        kind: "self_approval",
        severity: "critical",
        detail: `At "${stage.name}" the request was approved by the person who started it.`,
        actionId: a.id,
        actorId: a.actedById,
      });
    }
    if (a.onBehalfOfId) continue; // delegated acts are checked when they happen
    const named = stage.approverUserIds.includes(a.actedById);
    const role = i.roleOf(a.actedById);
    const roleOk =
      role === stage.approverRole ||
      (i.escalationLevel > 0 && stage.escalateToRole !== null && role === stage.escalateToRole);
    const admin = role === "SUPER_ADMIN";
    if (!(stage.approverUserIds.length ? named : roleOk) && !admin) {
      add({
        key: a.id,
        kind: "unauthorised_actor",
        severity: "high",
        detail: `At "${stage.name}" the decision was made by a ${role ? role.replace(/_/g, " ").toLowerCase() : "user"} who is not an approver for this stage.`,
        actionId: a.id,
        actorId: a.actedById,
      });
    }
  }

  const approvals = decisions.filter((a) => a.action === "approve");
  if (i.status === "approved") {
    if (approvals.length === 0)
      add({
        key: "none",
        kind: "approved_without_actions",
        severity: "critical",
        detail: "The request is approved but no approval is on record.",
      });
    const due = i.stages.filter(
      (s) => !i.disabledStageOrders.includes(s.order) && stageApplies(s, i.amount),
    );
    for (const s of due) {
      if (!approvals.some((a) => a.stageOrder === s.order))
        add({
          key: `stage-${s.order}`,
          kind: "skipped_stage",
          severity: "critical",
          detail: `"${s.name}" applies at this amount but has no approval.`,
        });
    }
  }

  const byActor = new Map<string, ChainAction[]>();
  for (const a of approvals) byActor.set(a.actedById, [...(byActor.get(a.actedById) ?? []), a]);
  for (const [actor, list] of byActor) {
    const distinctStages = [...new Set(list.map((a) => a.stageOrder))];
    if (distinctStages.length < 2) continue;
    const strict = distinctStages.filter((o) => stageOf(o)?.requireDistinctActor);
    if (strict.length)
      add({
        key: `${actor}-${strict.join("-")}`,
        kind: "repeat_approver",
        severity: "high",
        detail: `The same person approved stages ${distinctStages.join(" and ")}, and stage ${strict.join(", ")} needs a different person.`,
        actorId: actor,
      });
  }

  if (CLOSED.has(i.status) && i.closedAt) {
    for (const a of i.actions) {
      if (a.action === "reverse" || a.action === "comment" || a.action === "cancel") continue;
      if (a.actedAt.getTime() > i.closedAt.getTime() + 1000)
        add({
          key: a.id,
          kind: "action_after_close",
          severity: "high",
          detail: `A ${a.action} was recorded after the request was ${i.status}.`,
          actionId: a.id,
          actorId: a.actedById,
        });
    }
  }
  return out;
}

export const SEVERITY_ORDER: Record<string, number> = { critical: 0, high: 1, medium: 2 };
export const FINDING_STATUSES = ["open", "acknowledged", "resolved", "dismissed"] as const;

export function resolveProblem(status: string, note: string, to: string): string | null {
  if (!["acknowledged", "resolved", "dismissed"].includes(to))
    return "Choose acknowledge, resolve or dismiss.";
  if (status === "resolved" || status === "dismissed") return "This finding is already closed.";
  if (to === "acknowledged" && status === "acknowledged")
    return "This finding is already acknowledged.";
  if (to !== "acknowledged" && note.trim().length < 10)
    return "Say what was found or done (at least 10 characters).";
  return null;
}

/** An instance is frozen for further decisions while a critical finding on it is open. */
export const freezes = (f: { severity: string; status: string }) =>
  f.severity === "critical" && f.status === "open";
