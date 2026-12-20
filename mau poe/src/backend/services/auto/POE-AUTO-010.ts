import { asRole, defineService, ensure, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import { queueNotification, type EvidenceDoc, type PortfolioDoc } from "../../runtime/domain";
import sub001 from "../sub/POE-SUB-001";

export interface CriterionDoc {
  id: string;
  unitId: string;
  code?: string;
  required: boolean;
}
const COUNTS = new Set(["submitted", "accepted"]);

/**
 * Recomputes submission readiness for a portfolio from what is actually in the store, so the learner always sees a current
 * answer without pressing anything. Uses the same checklist rules as POE-SUB-001, and only notifies when readiness FLIPS
 * (not-ready -> ready), so learners are not pinged on every upload. A check within `debounceSec` of the last one is skipped.
 */
export default defineService<
  { portfolioId: string; debounceSec?: number },
  {
    portfolioId: string;
    ready: boolean;
    blocking: number;
    skipped?: boolean;
    flippedToReady: boolean;
    facts: Record<string, number | boolean>;
  }
>(
  {
    code: "POE-AUTO-010",
    name: "Recheck submission readiness when evidence changes",
    roles: ["system_admin", "institution_admin", "programme_coordinator", "student", "trainer"],
  },
  ({ portfolioId, debounceSec = 20 }, ctx) => {
    const rt = needRt(ctx);
    ensure(portfolioId, "portfolioId is required");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, portfolioId);
    if (!p) throw notFound(`portfolio ${portfolioId} not found`);
    if (ctx.actor.roles.length === 1 && ctx.actor.roles[0] === "student")
      ensure(ctx.actor.id === p.learnerId, "learners can only check their own portfolio");
    const prev = rt.store.get<{
      ready: boolean;
      checkedAt: string;
      blocking: number;
      evVersions: string;
    }>("poe.readiness", portfolioId);
    const evidence = rt.store.list<EvidenceDoc>(C.evidence, (e) => e.portfolioId === portfolioId);
    const sig = evidence.map((e) => `${e.id}:${e.version}`).join(",");
    if (
      prev &&
      prev.evVersions === sig &&
      Date.parse(ctx.now().toISOString()) - Date.parse(prev.checkedAt) < debounceSec * 1000
    )
      return {
        portfolioId,
        ready: prev.ready,
        blocking: prev.blocking,
        skipped: true,
        flippedToReady: false,
        facts: {},
      };
    const criteria: CriterionDoc[] = rt.store
      .list<{
        id: string;
        unitId: string;
        code?: string;
        mandatory?: boolean;
      }>(C2.criteria, (c) => p.unitIds.includes(c.unitId))
      .map(({ doc: c }) => ({
        id: c.id,
        unitId: c.unitId,
        code: c.code,
        required: c.mandatory !== false,
      }));
    const counted = evidence.map((e) => e.doc).filter((e) => COUNTS.has(e.status));
    const covered = new Set(counted.flatMap((e) => e.criterionIds));
    const unitsWithEvidence = new Set(
      criteria.filter((c) => covered.has(c.id)).map((c) => c.unitId),
    );
    const decl = rt.store.get<{ ownWork: boolean }>("poe.declaration", portfolioId);
    const facts = {
      unitsTotal: p.unitIds.length,
      unitsWithAnyEvidence: criteria.length
        ? unitsWithEvidence.size
        : counted.length
          ? p.unitIds.length
          : 0,
      requiredCriteriaUnmapped: criteria.filter((c) => c.required && !covered.has(c.id)).length,
      requiredDeclarationsMissing: decl ? 0 : 1,
      folioSectionsIncomplete: 0,
      qualityWarningsUnreviewed: evidence.filter(
        (e) => (e.doc as any).qualityWarning && !(e.doc as any).warningReviewed,
      ).length,
      openReturns: p.state === "returned" ? 1 : 0,
      evidenceStillDraft: evidence.filter(
        (e) => e.doc.status === "draft" || e.doc.status === "staged",
      ).length,
      learnerConfirmedOwnWork: !!decl?.ownWork,
    };
    const r = sub001.execute({ facts }, asRole(ctx, "programme_coordinator")) as unknown as {
      ready: boolean;
      blockingCount?: number;
      items?: Array<{ state: string }>;
    };
    const blocking =
      r.blockingCount ?? (r.items ?? []).filter((i) => i.state === "blocking").length;
    const flipped = !!r.ready && !prev?.ready;
    rt.store.put("poe.readiness", portfolioId, {
      ready: !!r.ready,
      blocking,
      checkedAt: ctx.now().toISOString(),
      evVersions: sig,
    });
    if (flipped) {
      rt.bus.publish("portfolio.ready_to_submit", { portfolioId, learnerId: p.learnerId });
      queueNotification(
        rt.store,
        {
          to: p.learnerId,
          channel: "email",
          template: "portfolio.ready",
          vars: { portfolioId },
          dedupeKey: `ready:${portfolioId}:${sig.length}`,
        },
        ctx.now().toISOString(),
      );
    }
    return { portfolioId, ready: !!r.ready, blocking, flippedToReady: flipped, facts };
  },
);
