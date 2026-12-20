import { defineService, ensure, needRt } from "../../core/service";
import { seededShuffle } from "../../core/prng";
import { sha256Hex } from "../../core/hash";
import { C } from "../../runtime/collections";
import type { DecisionDoc, StaffDoc } from "../../runtime/domain";

export interface SampleReason {
  decisionId: string;
  assessorId: string;
  reason: "mandatory:new_assessor" | "mandatory:corrected" | "mandatory:appealed" | "random";
}
export interface SamplePlan {
  selected: SampleReason[];
  perAssessor: Record<string, { decisions: number; selected: number; ratePct: number }>;
  seed: string;
}

/**
 * Chooses which final decisions get internal verification. Mandatory inclusion: the first `newAssessorCount` decisions of an
 * assessor flagged new, any corrected decision, and any decision whose portfolio has an appeal. The remainder is a seeded random
 * sample at `ratePct` per assessor, with at least one per assessor who made decisions - so the selection is reproducible from the
 * recorded seed (an auditor can re-run it) and nobody is skipped by luck.
 */
export function planSample(
  decisions: Array<{
    id: string;
    portfolioId: string;
    assessorId: string;
    status: string;
    at: string;
  }>,
  opts: {
    ratePct: number;
    seed: string;
    newAssessors?: string[];
    newAssessorCount?: number;
    appealed?: string[];
    alreadySampled?: string[];
  },
): SamplePlan {
  ensure(opts.ratePct >= 0 && opts.ratePct <= 100, "ratePct must be 0..100");
  const already = new Set(opts.alreadySampled ?? []);
  const appealed = new Set(opts.appealed ?? []);
  const fresh = new Set(opts.newAssessors ?? []);
  const eligible = decisions.filter((d) => !already.has(d.id) && d.status !== "recommended");
  const by = new Map<string, typeof eligible>();
  for (const d of eligible)
    (by.get(d.assessorId) ?? by.set(d.assessorId, []).get(d.assessorId)!).push(d);
  const selected: SampleReason[] = [];
  const perAssessor: SamplePlan["perAssessor"] = {};
  for (const [assessorId, list] of [...by].sort((a, b) => a[0].localeCompare(b[0]))) {
    list.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
    const chosen = new Map<string, SampleReason["reason"]>();
    if (fresh.has(assessorId))
      list
        .slice(0, opts.newAssessorCount ?? 5)
        .forEach((d) => chosen.set(d.id, "mandatory:new_assessor"));
    for (const d of list) {
      if (d.status === "corrected") chosen.set(d.id, "mandatory:corrected");
      if (appealed.has(d.portfolioId)) chosen.set(d.id, "mandatory:appealed");
    }
    const target = Math.max(1, Math.ceil((list.length * opts.ratePct) / 100));
    if (opts.ratePct > 0)
      for (const d of seededShuffle(
        list.filter((x) => !chosen.has(x.id)),
        `${opts.seed}:${assessorId}`,
      )) {
        if (chosen.size >= target) break;
        chosen.set(d.id, "random");
      }
    for (const [decisionId, reason] of chosen) selected.push({ decisionId, assessorId, reason });
    perAssessor[assessorId] = {
      decisions: list.length,
      selected: chosen.size,
      ratePct: Math.round((chosen.size / list.length) * 1000) / 10,
    };
  }
  return { selected, perAssessor, seed: opts.seed };
}

export default defineService<
  { ratePct?: number; periodKey?: string; newAssessorCount?: number },
  { plan: SamplePlan; assigned: Array<{ decisionId: string; verifierId: string | null }> }
>(
  {
    code: "POE-AUTO-006",
    name: "Select decisions for internal verification automatically",
    roles: ["system_admin", "qa_officer", "internal_verifier", "institution_admin"],
  },
  ({ ratePct = 20, periodKey, newAssessorCount }, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now();
    const seed = `sample:${periodKey ?? now.toISOString().slice(0, 10)}`;
    const decisions = rt.store
      .list<DecisionDoc>(C.decision, (d) => d.status !== "recommended")
      .map((d) => ({
        id: d.doc.id,
        portfolioId: d.doc.portfolioId,
        assessorId: d.doc.decidedBy,
        status: d.doc.status,
        at: d.doc.decidedAt,
      }));
    const sampled = rt.store
      .list<{ decisionId: string }>("poe.sample")
      .map((s) => s.doc.decisionId);
    const staff = rt.store.list<StaffDoc>(C.staff).map((s) => s.doc);
    const newAssessors = staff.filter((s) => (s as any).newAssessor).map((s) => s.id);
    const appealed = rt.store.list<{ portfolioId: string }>(C.appeal).map((a) => a.doc.portfolioId);
    const plan = planSample(decisions, {
      ratePct,
      seed,
      newAssessors,
      newAssessorCount,
      appealed,
      alreadySampled: sampled,
    });
    const verifiers = staff.filter((s) => s.active && s.roles.includes("internal_verifier"));
    const load = new Map<string, number>();
    for (const s of rt.store.list<{ verifierId: string | null; status: string }>("poe.sample"))
      if (s.doc.verifierId && s.doc.status === "pending")
        load.set(s.doc.verifierId, (load.get(s.doc.verifierId) ?? 0) + 1);
    const assigned: Array<{ decisionId: string; verifierId: string | null }> = [];
    for (const s of plan.selected) {
      const independent = verifiers
        .filter((v) => v.id !== s.assessorId)
        .sort(
          (a, b) => (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0) || a.id.localeCompare(b.id),
        )[0]; // verifier must not be the assessor
      if (independent) load.set(independent.id, (load.get(independent.id) ?? 0) + 1);
      rt.store.put("poe.sample", s.decisionId, {
        ...s,
        seed,
        selectedAt: now.toISOString(),
        verifierId: independent?.id ?? null,
        status: "pending",
        fingerprint: sha256Hex(`${seed}|${s.decisionId}|${s.reason}`).slice(0, 12),
      });
      assigned.push({ decisionId: s.decisionId, verifierId: independent?.id ?? null });
    }
    if (plan.selected.length)
      rt.bus.publish("verification.sample_selected", {
        count: plan.selected.length,
        seed,
        unassigned: assigned.filter((a) => !a.verifierId).length,
      });
    return { plan, assigned };
  },
);
