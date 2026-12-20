import { defineService, needRt } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { CriterionDoc } from "./POE-AUTO-010";
import type { DecisionDoc, EvidenceDoc, PortfolioDoc, ReviewDoc } from "../../runtime/domain";

export interface Issue {
  kind: string;
  severity: "high" | "medium" | "low";
  entity: string;
  detail: string;
}

/** Cross-collection consistency scan. Reports problems; it never "fixes" data on its own. */
export default defineService<
  { checkBlobs?: boolean },
  {
    issues: Issue[];
    counts: Record<string, number>;
    examined: { portfolios: number; evidence: number; reviews: number; decisions: number };
  }
>(
  {
    code: "POE-AUTO-017",
    name: "Scan for orphaned and inconsistent records",
    roles: ["system_admin", "qa_officer", "institution_admin"],
  },
  ({ checkBlobs = true }, ctx) => {
    const rt = needRt(ctx);
    const issues: Issue[] = [];
    const ports = new Map(rt.store.list<PortfolioDoc>(C.portfolio).map((p) => [p.id, p.doc]));
    const evid = rt.store.list<EvidenceDoc>(C.evidence);
    const reviews = rt.store.list<ReviewDoc>(C.review);
    const decisions = rt.store.list<DecisionDoc>(C.decision);
    const crit = new Set(rt.store.list<{ id: string }>(C2.criteria).map((c) => c.id));
    const byHash = new Map<string, EvidenceDoc[]>();
    for (const { id, doc: e } of evid) {
      const p = ports.get(e.portfolioId);
      if (!p)
        issues.push({
          kind: "orphan_evidence",
          severity: "high",
          entity: id,
          detail: `portfolio ${e.portfolioId} does not exist`,
        });
      else if (p.learnerId !== e.learnerId)
        issues.push({
          kind: "evidence_owner_mismatch",
          severity: "high",
          entity: id,
          detail: `evidence belongs to ${e.learnerId} but portfolio to ${p.learnerId}`,
        });
      if (crit.size)
        for (const c of e.criterionIds)
          if (!crit.has(c))
            issues.push({
              kind: "unknown_criterion",
              severity: "medium",
              entity: id,
              detail: `criterion ${c} is not in the curriculum`,
            });
      if (checkBlobs && e.fileKey && !rt.blobs.head(e.fileKey))
        issues.push({
          kind: "missing_blob",
          severity: "high",
          entity: id,
          detail: `file ${e.fileKey.slice(0, 12)}… has no stored copy`,
        });
      if (e.sha256 && e.fileKey && e.sha256 !== e.fileKey)
        issues.push({
          kind: "hash_mismatch",
          severity: "high",
          entity: id,
          detail: "recorded hash differs from stored file key",
        });
      if (e.sha256) (byHash.get(e.sha256) ?? byHash.set(e.sha256, []).get(e.sha256)!).push(e);
    }
    for (const [h, list] of byHash) {
      const owners = new Set(list.map((x) => x.learnerId));
      if (owners.size > 1)
        issues.push({
          kind: "identical_file_across_learners",
          severity: "medium",
          entity: h.slice(0, 12),
          detail: `same file submitted by ${owners.size} learners: ${[...owners].join(", ")} (review for collusion or a shared template)`,
        });
    }
    const openByPortfolio = new Map<string, number>();
    for (const r of reviews)
      if (r.doc.status === "open") {
        openByPortfolio.set(r.doc.portfolioId, (openByPortfolio.get(r.doc.portfolioId) ?? 0) + 1);
        const p = ports.get(r.doc.portfolioId);
        if (!p)
          issues.push({
            kind: "review_without_portfolio",
            severity: "high",
            entity: r.id,
            detail: `portfolio ${r.doc.portfolioId} missing`,
          });
        else if (!["submitted", "under_review"].includes(p.state))
          issues.push({
            kind: "open_review_on_closed_portfolio",
            severity: "medium",
            entity: r.id,
            detail: `portfolio is ${p.state}`,
          });
      }
    for (const [pid, n] of openByPortfolio)
      if (n > 1)
        issues.push({
          kind: "multiple_open_reviews",
          severity: "medium",
          entity: pid,
          detail: `${n} open reviews`,
        });
    for (const [id, p] of ports)
      if (p.state === "under_review" && !openByPortfolio.has(id))
        issues.push({
          kind: "under_review_without_review",
          severity: "high",
          entity: id,
          detail: "no open review assignment",
        });
    for (const { id, doc: d } of decisions) {
      if (!ports.has(d.portfolioId))
        issues.push({
          kind: "decision_without_portfolio",
          severity: "high",
          entity: id,
          detail: `portfolio ${d.portfolioId} missing`,
        });
      if (d.decidedBy === ports.get(d.portfolioId)?.learnerId)
        issues.push({
          kind: "self_assessed",
          severity: "high",
          entity: id,
          detail: "decision made by the learner",
        });
    }
    const counts: Record<string, number> = {};
    for (const i of issues) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
    rt.store.put("ops.dq", ctx.now().toISOString().slice(0, 16), {
      at: ctx.now().toISOString(),
      total: issues.length,
      counts,
    });
    if (issues.some((i) => i.severity === "high"))
      rt.bus.publish("dataquality.issues_found", {
        high: issues.filter((i) => i.severity === "high").length,
        total: issues.length,
      });
    return {
      issues,
      counts,
      examined: {
        portfolios: ports.size,
        evidence: evid.length,
        reviews: reviews.length,
        decisions: decisions.length,
      },
    };
  },
);
