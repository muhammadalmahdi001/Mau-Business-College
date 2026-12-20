import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
export interface MapLink {
  id: string;
  portfolioId: string;
  evidenceId: string;
  criterionId: string;
  strength: "primary" | "supporting";
  mappedBy: string;
  mappedAt: string;
  rationale?: string;
  confirmedBy?: string;
  confirmedAt?: string;
}
type In =
  | {
      op: "link";
      portfolioId: string;
      evidenceId: string;
      criterionId: string;
      strength?: "primary" | "supporting";
      rationale?: string;
    }
  | { op: "unlink"; evidenceId: string; criterionId: string; reason: string }
  | { op: "confirm"; evidenceId: string; criterionId: string }
  | { op: "matrix"; portfolioId: string };
/**
 * Many-to-many evidence ↔ criterion mapping with a real join record: one item can evidence many criteria and one criterion can be evidenced by many items. Each link says who mapped it, whether the evidence is primary
 * or supporting for that criterion, and (optionally) a short rationale; an assessor confirms links. The evidence record's `criterionIds` is kept in step so existing services keep working. Unlinking is refused once
 * a final decision depends on the link; `matrix` returns evidence × criteria with counts and flags items mapped to many criteria without a rationale (>5) and criteria with no primary evidence.
 */
export default defineService<In, any>(
  {
    code: "POE-MAP-014",
    name: "Support many-to-many evidence-to-criterion relationships",
    roles: [
      "student",
      "trainer",
      "internal_assessor",
      "rpl_assessor",
      "programme_coordinator",
      "internal_verifier",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = C2.mapping;
    const now = ctx.now().toISOString();
    const key = (e: string, c: string) => `${e}|${c}`;
    if (i.op === "matrix") {
      const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
      if (!p) throw notFound("portfolio not found");
      if (p.learnerId !== ctx.actor.id && ctx.actor.roles.every((r) => r === "student"))
        throw forbidden("not your portfolio");
      const links = rt.store.list<MapLink>(col, (l) => l.portfolioId === p.id).map((x) => x.doc);
      const crit = rt.store
        .list<{ id: string; unitId: string }>(C2.criteria, (c) => p.unitIds.includes(c.unitId))
        .map((x) => x.doc);
      const per = new Map<string, number>();
      for (const l of links) per.set(l.evidenceId, (per.get(l.evidenceId) ?? 0) + 1);
      return {
        links,
        evidenceWithManyCriteria: [...per]
          .filter(([, n]) => n > 5)
          .map(([id]) => id)
          .filter((id) =>
            links.filter((l) => l.evidenceId === id).some((l) => !l.rationale?.trim()),
          ),
        criteriaWithoutPrimary: crit
          .filter((c) => !links.some((l) => l.criterionId === c.id && l.strength === "primary"))
          .map((c) => c.id),
        counts: {
          links: links.length,
          evidence: per.size,
          criteria: new Set(links.map((l) => l.criterionId)).size,
        },
      };
    }
    const e = rt.store.get<EvidenceDoc>(C.evidence, i.evidenceId);
    if (!e) throw notFound("evidence not found");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, e.portfolioId)!;
    const own = p.learnerId === ctx.actor.id;
    const staff = ctx.actor.roles.some((r) => r !== "student");
    if (!own && !staff) throw forbidden("not your evidence");
    const crit = rt.store.get<{ id: string; unitId: string }>(C2.criteria, i.criterionId);
    if (!crit) throw notFound("criterion not found");
    ensure(
      p.unitIds.includes(crit.unitId),
      "that criterion belongs to a unit this portfolio is not enrolled in",
    );
    const k = key(e.id, crit.id);
    const cur = rt.store.get<MapLink>(col, k);
    const lock = () =>
      rt.store.list<{ id: string; portfolioId: string; criterionId?: string; status: string }>(
        C.decision,
        (d) => d.portfolioId === p.id && d.criterionId === crit.id && d.status === "final",
      ).length > 0;
    if (i.op === "link") {
      if (cur) throw conflict("already linked");
      ensure(
        !["rejected", "disposed", "superseded"].includes(e.status as string),
        `evidence is ${e.status}`,
      );
      ensure(
        ["draft", "active", "returned", "under_review"].includes(p.state),
        `portfolio is ${p.state}`,
      );
      if (i.strength === "primary") {
        const other = rt.store.list<MapLink>(
          col,
          (l) => l.evidenceId === e.id && l.strength === "primary",
        ).length;
        ensure(
          other < 3,
          "an item can be the primary evidence for at most 3 criteria; mark the rest as supporting",
        );
      }
      const l: MapLink = {
        id: k,
        portfolioId: p.id,
        evidenceId: e.id,
        criterionId: crit.id,
        strength: i.strength ?? "supporting",
        mappedBy: ctx.actor.id,
        mappedAt: now,
        rationale: i.rationale?.trim(),
      };
      rt.store.transaction((tx) => {
        tx.put(col, k, l);
        tx.put(C.evidence, e.id, {
          ...e,
          criterionIds: [...new Set([...e.criterionIds, crit.id])],
        });
      });
      return { link: l, criteriaOnEvidence: [...new Set([...e.criterionIds, crit.id])] };
    }
    if (!cur) throw notFound("that link does not exist");
    if (i.op === "confirm") {
      ensure(
        ctx.actor.roles.some((r) => ["internal_assessor", "rpl_assessor"].includes(r)) &&
          p.assessorId === ctx.actor.id,
        "only the assigned assessor confirms mappings",
      );
      rt.store.put(col, k, { ...cur, confirmedBy: ctx.actor.id, confirmedAt: now });
      return { confirmed: true };
    }
    if (lock())
      throw conflict("a final assessment decision relies on this criterion; it cannot be unlinked");
    if (
      cur.confirmedAt &&
      !ctx.actor.roles.some((r) => ["internal_assessor", "programme_coordinator"].includes(r))
    )
      throw forbidden("a confirmed mapping can only be removed by the assessor or coordinator");
    ensure(i.reason.trim().length >= 5, "give a reason");
    rt.store.transaction((tx) => {
      tx.delete(col, k);
      tx.put(C.evidence, e.id, { ...e, criterionIds: e.criterionIds.filter((c) => c !== crit.id) });
    });
    rt.audit({
      actor: ctx.actor.id,
      action: "mapping.unlinked",
      entity: "evidence",
      entityId: e.id,
      data: { criterionId: crit.id, reason: i.reason },
    });
    return { unlinked: true };
  },
);
