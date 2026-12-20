import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc } from "../../runtime/domain";
import { canAccessPortfolio, loadFolio, makeRef, portfolioOrThrow, saveFolio } from "./folio-core";
/**
 * Sequential folio numbering. Numbers start at 1, are gap-free in the order evidence is added to the folio, and are NEVER reused: removing an item leaves a
 * tombstone number unless the folio is still a draft, in which case `renumber` closes the gaps. Once a portfolio is submitted the folio is frozen
 * (FOL-022) and nothing here changes it. `assign` is idempotent per evidence item.
 */
type In =
  | { op: "assign"; portfolioId: string; evidenceIds?: string[] }
  | { op: "renumber"; portfolioId: string }
  | { op: "get"; portfolioId: string };
export default defineService<In, any>(
  {
    code: "POE-FOL-007",
    name: "Support sequential folio numbering",
    roles: [
      "student",
      "trainer",
      "internal_assessor",
      "programme_coordinator",
      "internal_verifier",
      "external_verifier",
      "qa_officer",
      "registrar",
      "system_admin",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const p = portfolioOrThrow(ctx, i.portfolioId);
    if (!canAccessPortfolio(ctx, p)) throw forbidden("not your portfolio");
    const f = loadFolio(ctx, p.id);
    if (i.op === "get") return { folio: f };
    if (!["draft", "active", "returned"].includes(p.state) || f.frozenAt)
      throw conflict("the folio is frozen once the portfolio is submitted");
    const own = p.learnerId === ctx.actor.id;
    ensure(
      own ||
        ctx.actor.roles.some((r) =>
          ["trainer", "programme_coordinator", "system_admin"].includes(r),
        ),
      "only the learner or their trainer numbers the folio",
    );
    const now = ctx.now().toISOString();
    if (i.op === "renumber") {
      ensure(p.state === "draft", "renumbering is only allowed while the portfolio is a draft");
      const alive = f.entries.filter((e) => {
        const ev = rt.store.get<EvidenceDoc>(C.evidence, e.evidenceId);
        return ev && !["rejected", "disposed"].includes(ev.status as string);
      });
      const next = alive
        .sort((a, b) => a.folioNo - b.folioNo)
        .map((e, k) => {
          const ev = rt.store.get<EvidenceDoc>(C.evidence, e.evidenceId)!;
          return { ...e, folioNo: k + 1, ref: makeRef(p.id, k + 1, e.evidenceId, ev.sha256) };
        });
      saveFolio(ctx, { ...f, entries: next, nextNo: next.length + 1 });
      rt.audit({
        actor: ctx.actor.id,
        action: "folio.renumbered",
        entity: "portfolio",
        entityId: p.id,
        data: { entries: next.length },
      });
      return { folio: loadFolio(ctx, p.id) };
    }
    const evs =
      i.evidenceIds ??
      rt.store
        .list<EvidenceDoc>(
          C.evidence,
          (e) =>
            e.portfolioId === p.id &&
            !["rejected", "superseded", "disposed"].includes(e.status as string),
        )
        .map((x) => x.doc)
        .sort(
          (a, b) =>
            (a.submittedAt ?? a.collectedAt).localeCompare(b.submittedAt ?? b.collectedAt) ||
            a.id.localeCompare(b.id),
        )
        .map((e) => e.id);
    const have = new Set(f.entries.map((e) => e.evidenceId));
    let n = f.nextNo;
    const added: typeof f.entries = [];
    for (const id of evs) {
      if (have.has(id)) continue;
      const ev = rt.store.get<EvidenceDoc>(C.evidence, id);
      if (!ev || ev.portfolioId !== p.id) throw notFound(`evidence ${id} is not in this portfolio`);
      added.push({
        evidenceId: id,
        folioNo: n,
        ref: makeRef(p.id, n, id, ev.sha256),
        assignedAt: now,
        assignedBy: ctx.actor.id,
      });
      n++;
    }
    if (added.length) {
      saveFolio(ctx, { ...f, entries: [...f.entries, ...added], nextNo: n });
      rt.audit({
        actor: ctx.actor.id,
        action: "folio.numbered",
        entity: "portfolio",
        entityId: p.id,
        data: { added: added.length },
      });
    }
    return { added, folio: loadFolio(ctx, p.id) };
  },
);
