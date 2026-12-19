// B2 WFL-002 / WFL-003 / WFL-005 / WFL-007 / WFL-014 — who may act on a stage. Pure: no database access.

export type GuardActor = { id: string; role: string };
export type GuardStage = {
  order: number;
  name: string;
  approverRole: string;
  requiredEvidence?: { label: string; required?: boolean }[] | null;
  requireDistinctActor?: boolean;
};
export type ActionRow = {
  stageOrder: number;
  action: string;
  actedById: string;
  onBehalfOfId?: string | null;
};
export type DelegatorLite = { fromUserId: string; fromRole: string };

export type ActPermission =
  | {
      allowed: true;
      via: "named_approver" | "role" | "delegate" | "escalation" | "super_admin";
      onBehalfOfId?: string;
    }
  | { allowed: false; reason: string };

/**
 * Permission to decide (approve / reject) the current stage.
 *  - A stage with named approvers can only be decided by those people, or by someone they delegated to.
 *  - Otherwise the approver role decides; SUPER_ADMIN may also act on a role-gated stage.
 *  - After an escalation the escalation role may also decide.
 */
export function canDecide(input: {
  actor: GuardActor;
  stage: GuardStage;
  namedApproverIds: string[];
  delegators: DelegatorLite[];
  escalatedRoles: string[];
}): ActPermission {
  const { actor, stage, namedApproverIds, delegators, escalatedRoles } = input;
  if (namedApproverIds.length > 0) {
    if (namedApproverIds.includes(actor.id)) return { allowed: true, via: "named_approver" };
    const d = delegators.find((x) => namedApproverIds.includes(x.fromUserId));
    if (d) return { allowed: true, via: "delegate", onBehalfOfId: d.fromUserId };
  } else {
    if (stage.approverRole === actor.role) return { allowed: true, via: "role" };
    const d = delegators.find((x) => x.fromRole === stage.approverRole);
    if (d) return { allowed: true, via: "delegate", onBehalfOfId: d.fromUserId };
    if (actor.role === "SUPER_ADMIN") return { allowed: true, via: "super_admin" };
  }
  if (escalatedRoles.includes(actor.role)) return { allowed: true, via: "escalation" };
  return {
    allowed: false,
    reason:
      namedApproverIds.length > 0
        ? `The "${stage.name}" stage can only be decided by the people named for it.`
        : `Only ${stage.approverRole} can decide the "${stage.name}" stage right now.`,
  };
}

/** WFL-014 — nobody decides a request they started, and nobody decides it on behalf of the person who started it. */
export function selfApprovalViolation(input: {
  actorId: string;
  onBehalfOfId?: string | null;
  startedById: string;
  action: string;
}): string | null {
  if (input.action !== "approve" && input.action !== "reject") return null;
  if (input.actorId === input.startedById || input.onBehalfOfId === input.startedById) {
    return "You started this request, so you cannot approve or reject it. Ask another approver.";
  }
  return null;
}

/** Actions that count for separation of duties: everything since the instance was last (re)submitted. */
export function currentCycleActions<T extends { action: string }>(actions: T[]): T[] {
  let start = 0;
  actions.forEach((a, i) => {
    if (a.action === "resubmit" || a.action === "start") start = i + 1;
  });
  return actions.slice(start);
}

/** WFL-005 — the same person may not approve two different stages of one request. */
export function separationViolation(input: {
  actorId: string;
  onBehalfOfId?: string | null;
  stage: GuardStage;
  actions: ActionRow[];
}): string | null {
  if (input.stage.requireDistinctActor === false) return null;
  const earlier = currentCycleActions(input.actions).filter(
    (a) => a.action === "approve" && a.stageOrder !== input.stage.order,
  );
  const people = new Set([input.actorId, input.onBehalfOfId].filter(Boolean) as string[]);
  const clash = earlier.find(
    (a) => people.has(a.actedById) || (a.onBehalfOfId ? people.has(a.onBehalfOfId) : false),
  );
  return clash
    ? "You already approved an earlier stage of this request. A different person must decide this stage."
    : null;
}

export type EvidenceLite = {
  stageOrder: number;
  label: string;
  supersededAt?: Date | string | null;
};

/** WFL-007 — required evidence labels with no live (not superseded) item attached for the stage. */
export function missingEvidence(stage: GuardStage, evidence: EvidenceLite[]): string[] {
  const needed = (stage.requiredEvidence ?? [])
    .filter((e) => e.required !== false)
    .map((e) => e.label.trim())
    .filter(Boolean);
  const have = new Set(
    evidence
      .filter((e) => e.stageOrder === stage.order && !e.supersededAt)
      .map((e) => e.label.trim().toLowerCase()),
  );
  return needed.filter((label) => !have.has(label.toLowerCase()));
}

export function parseRequiredEvidence(raw: unknown): { label: string; required: boolean }[] {
  if (!Array.isArray(raw)) return [];
  const out: { label: string; required: boolean }[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === "object" &&
      typeof (item as { label?: unknown }).label === "string"
    ) {
      const label = ((item as { label: string }).label || "").trim();
      if (label) out.push({ label, required: (item as { required?: unknown }).required !== false });
    }
  }
  return out;
}
