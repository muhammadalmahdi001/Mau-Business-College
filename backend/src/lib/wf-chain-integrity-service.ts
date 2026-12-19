// B3 ROOT-030 — approval-chain integrity: scan for approvals that bypassed the chain, block further decisions on a frozen request, and track findings to closure.
import { prisma } from "./prisma.js";
import {
  analyseChain,
  freezes,
  KIND_TEXT,
  resolveProblem,
  SEVERITY_ORDER,
  type ChainStage,
  type FindingKind,
} from "./wf-chain-integrity-rules.js";
import { parseSettings } from "./workflow-config-rules.js";
import {
  approversByStage,
  audit,
  fail,
  nameMap,
  notifyUsers,
  toNum,
  type Actor,
} from "./wf-common.js";

export async function scanChains(actor: Actor, days = 30) {
  const since = new Date(Date.now() - Math.min(Math.max(days, 1), 365) * 86_400_000);
  const insts = await prisma.workflowInstance.findMany({
    where: { OR: [{ startedAt: { gte: since } }, { completedAt: { gte: since } }] },
    include: {
      definition: { include: { stages: { orderBy: { order: "asc" } } } },
      actions: { orderBy: [{ seq: "asc" }, { actedAt: "asc" }] },
    },
    take: 1000,
  });
  const userIds = [
    ...new Set(
      insts.flatMap((i) =>
        i.actions.flatMap((a) => [a.actedById, a.onBehalfOfId ?? ""]).filter(Boolean),
      ),
    ),
  ];
  const roleMap = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, role: true },
      })
    ).map((u) => [u.id, u.role as string]),
  );
  let created = 0;
  let checked = 0;
  for (const inst of insts) {
    checked += 1;
    const named = await approversByStage(inst.definition.stages.map((s) => s.id));
    const stages: ChainStage[] = inst.definition.stages.map((s) => ({
      order: s.order,
      name: s.name,
      approverRole: s.approverRole as string,
      requireDistinctActor: s.requireDistinctActor,
      minAmount: toNum(s.minAmount),
      maxAmount: toNum(s.maxAmount),
      approverUserIds: named.get(s.id) ?? [],
      escalateToRole: (s.escalateToRole as string | null) ?? null,
    }));
    const found = analyseChain({
      instanceId: inst.id,
      title: inst.title,
      status: inst.status,
      startedById: inst.startedById,
      amount: toNum(inst.amount),
      escalationLevel: inst.escalationLevel,
      closedAt: inst.completedAt ?? inst.cancelledAt ?? inst.reversedAt,
      disabledStageOrders: parseSettings(inst.definition.settings).disabledStageOrders,
      stages,
      actions: inst.actions.map((a) => ({
        id: a.id,
        stageOrder: a.stageOrder,
        action: a.action,
        actedById: a.actedById,
        onBehalfOfId: a.onBehalfOfId,
        actedAt: a.actedAt,
      })),
      roleOf: (id) => roleMap.get(id),
    });
    for (const f of found) {
      const exists = await prisma.wfBypassFinding.findUnique({
        where: { fingerprint: f.fingerprint },
        select: { id: true },
      });
      if (exists) continue;
      await prisma.wfBypassFinding.create({
        data: {
          fingerprint: f.fingerprint,
          instanceId: inst.id,
          instanceTitle: inst.title,
          kind: f.kind,
          severity: f.severity,
          detail: f.detail,
          actionId: f.actionId ?? null,
          actorId: f.actorId ?? null,
        },
      });
      created += 1;
    }
  }
  if (created > 0) {
    const principals = await prisma.user.findMany({
      where: { role: { in: ["PRINCIPAL", "AUDITOR"] }, isActive: true },
      select: { id: true },
    });
    await notifyUsers(
      principals.map((p) => p.id),
      "Approval chain findings",
      `${created} new approval-chain finding${created === 1 ? "" : "s"} need review.`,
    );
  }
  await audit(actor, "CHAIN_SCAN", "scan", { checked, created, days });
  return { checked, created, days };
}

/** Called by act() before a decision is recorded. A request with an open critical finding is frozen. */
export async function assertNoChainBypass(actor: Actor, instanceId: string) {
  const open = await prisma.wfBypassFinding.findMany({
    where: { instanceId, status: "open", severity: "critical" },
    select: { id: true, severity: true, status: true, kind: true },
  });
  if (!open.some(freezes)) return;
  await prisma.wfBypassFinding
    .create({
      data: {
        fingerprint: `${instanceId}:blocked_attempt:${actor.id}:${Date.now()}`,
        instanceId,
        instanceTitle: "",
        kind: "blocked_attempt",
        severity: "medium",
        detail: "A decision was attempted while a critical finding was open.",
        actorId: actor.id,
        status: "acknowledged",
        acknowledgedAt: new Date(),
      },
    })
    .catch(() => null);
  fail(
    409,
    "This request is on hold while an approval-chain finding is reviewed. Ask the Principal or the auditor.",
  );
}

export async function listFindings(f: { status?: string; kind?: string; severity?: string }) {
  const rows = await prisma.wfBypassFinding.findMany({
    where: {
      ...(f.status ? { status: f.status } : {}),
      ...(f.kind ? { kind: f.kind } : {}),
      ...(f.severity ? { severity: f.severity } : {}),
    },
    orderBy: { detectedAt: "desc" },
    take: 300,
  });
  const titles = new Map(
    (
      await prisma.workflowInstance.findMany({
        where: { id: { in: rows.map((r) => r.instanceId) } },
        select: { id: true, title: true },
      })
    ).map((i) => [i.id, i.title]),
  );
  const names = await nameMap(rows.flatMap((r) => [r.actorId, r.acknowledgedById, r.resolvedById]));
  return rows
    .map((r) => ({
      id: r.id,
      instanceId: r.instanceId,
      request: r.instanceTitle || titles.get(r.instanceId) || "Workflow request",
      kind: r.kind,
      kindText: KIND_TEXT[r.kind as FindingKind] ?? r.kind,
      severity: r.severity,
      detail: r.detail,
      actor: r.actorId ? (names.get(r.actorId) ?? "Unknown user") : "",
      status: r.status,
      frozen: freezes(r),
      detectedAt: r.detectedAt.toISOString(),
      handledBy: names.get(r.resolvedById ?? r.acknowledgedById ?? "") ?? "",
      note: r.resolvedNote,
    }))
    .sort(
      (a, b) =>
        (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3) ||
        b.detectedAt.localeCompare(a.detectedAt),
    );
}

export async function handleFinding(actor: Actor, id: string, to: string, note: string) {
  const row = await prisma.wfBypassFinding.findUnique({ where: { id } });
  if (!row) fail(404, "Finding not found.");
  const bad = resolveProblem(row.status, note, to);
  if (bad) fail(400, bad);
  if (row.actorId === actor.id) fail(403, "You cannot close a finding about your own action.");
  const data =
    to === "acknowledged"
      ? { status: to, acknowledgedById: actor.id, acknowledgedAt: new Date() }
      : { status: to, resolvedById: actor.id, resolvedAt: new Date(), resolvedNote: note.trim() };
  const out = await prisma.wfBypassFinding.update({ where: { id }, data });
  await audit(actor, `CHAIN_FINDING_${to.toUpperCase()}`, row.instanceId, {
    findingId: id,
    kind: row.kind,
  });
  return out;
}

export async function integritySummary() {
  const rows = await prisma.wfBypassFinding.groupBy({
    by: ["status", "severity"],
    _count: { _all: true },
  });
  const n = (status: string, sev?: string) =>
    rows
      .filter((r) => r.status === status && (!sev || r.severity === sev))
      .reduce((s, r) => s + r._count._all, 0);
  return {
    open: n("open"),
    openCritical: n("open", "critical"),
    acknowledged: n("acknowledged"),
    closed: n("resolved") + n("dismissed"),
  };
}
