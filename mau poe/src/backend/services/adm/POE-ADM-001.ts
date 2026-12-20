import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type {
  PortfolioDoc,
  EvidenceDoc,
  ReviewDoc,
  OutboxDoc,
  CorrectiveActionDoc,
} from "../../runtime/domain";
/** Live administration dashboard: every figure is computed from the store at call time (portfolio states, review backlog and overdue, evidence quarantine, notification backlog, open actions, queue health, last backup). Nothing is cached or invented. */
export default defineService<{ programmeId?: string }, any>(
  {
    code: "POE-ADM-001",
    name: "Provide an authorised PoE administration dashboard",
    roles: [
      "institution_admin",
      "system_admin",
      "programme_coordinator",
      "qa_officer",
      "registrar",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now().toISOString();
    const ps = rt.store
      .list<PortfolioDoc>(C.portfolio, (p) => !i.programmeId || p.programmeId === i.programmeId)
      .map((x) => x.doc);
    const byState: Record<string, number> = {};
    for (const p of ps) byState[p.state] = (byState[p.state] ?? 0) + 1;
    const ids = new Set(ps.map((p) => p.id));
    const reviews = rt.store
      .list<ReviewDoc>(C.review, (r) => ids.has(r.portfolioId))
      .map((x) => x.doc);
    const open = reviews.filter((r) => r.status === "open");
    const ev = rt.store
      .list<EvidenceDoc>(C.evidence, (e) => ids.has(e.portfolioId))
      .map((x) => x.doc);
    const outbox = rt.store.list<OutboxDoc>(C.outbox).map((x) => x.doc);
    const acts = rt.store
      .list<CorrectiveActionDoc>(C.correctiveAction, (a) => a.status === "open")
      .map((x) => x.doc);
    const backups = rt.store
      .list<{ at: string; ok: boolean }>(C.backups)
      .map((x) => x.doc)
      .sort((a, b) => b.at.localeCompare(a.at));
    return {
      generatedAt: now,
      portfolios: {
        total: ps.length,
        byState,
        stale: ps.filter(
          (p) =>
            ["active", "draft"].includes(p.state) &&
            p.lastActivityAt &&
            Date.parse(now) - Date.parse(p.lastActivityAt) > 30 * 86400000,
        ).length,
      },
      reviews: {
        open: open.length,
        overdue: open.filter((r) => r.dueAt < now).length,
        escalated: open.filter((r) => r.escalationLevel > 0).length,
      },
      evidence: {
        total: ev.length,
        quarantined: ev.filter((e) => e.quarantinedReason).length,
        rejected: ev.filter((e) => e.status === "rejected").length,
      },
      notifications: {
        pending: outbox.filter((o) => o.status === "pending").length,
        failed: outbox.filter((o) => o.status === "failed").length,
      },
      correctiveActions: { open: acts.length, overdue: acts.filter((a) => a.dueAt < now).length },
      backups: { last: backups[0]?.at ?? null, lastOk: backups[0]?.ok ?? null },
      events: { lastSeq: rt.bus.lastSeq() },
    };
  },
);
