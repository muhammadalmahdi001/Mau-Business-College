import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { canAccessPortfolio, portfolioOrThrow } from "./folio-core";
export interface PhysicalItem {
  id: string;
  portfolioId: string;
  label: string;
  description: string;
  kind: "binder_page" | "product" | "logbook" | "certificate_original" | "other";
  binderNo?: string;
  pageFrom?: number;
  pageTo?: number;
  shelf?: string;
  criterionIds: string[];
  custodian: string;
  addedBy: string;
  addedAt: string;
  artefactId?: string;
}
type In =
  | {
      op: "add";
      portfolioId: string;
      label: string;
      description: string;
      kind: PhysicalItem["kind"];
      binderNo?: string;
      pageFrom?: number;
      pageTo?: number;
      shelf?: string;
      criterionIds?: string[];
      custodian: string;
      artefactId?: string;
    }
  | { op: "remove"; id: string; reason: string }
  | { op: "index"; portfolioId: string };
/** Index of a PHYSICAL portfolio: items on binder pages (page ranges that must not overlap within a binder), products, logbooks, original certificates. Sorted by binder and page, with continuity checks (page gaps are reported, overlaps refused) so a verifier can find any item by hand from the digital index. */
export default defineService<In, any>(
  {
    code: "POE-FOL-023",
    name: "Support a physical-portfolio reference index",
    roles: [
      "student",
      "trainer",
      "internal_assessor",
      "centre_manager",
      "programme_coordinator",
      "internal_verifier",
      "external_verifier",
      "qa_officer",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = "folio.physical";
    const items = (pid: string) =>
      rt.store.list<PhysicalItem>(col, (x) => x.portfolioId === pid).map((x) => x.doc);
    if (i.op === "index") {
      const p = portfolioOrThrow(ctx, i.portfolioId);
      if (!canAccessPortfolio(ctx, p)) throw forbidden("not your portfolio");
      const all = items(p.id).sort(
        (a, b) =>
          (a.binderNo ?? "~").localeCompare(b.binderNo ?? "~") ||
          (a.pageFrom ?? 0) - (b.pageFrom ?? 0) ||
          a.id.localeCompare(b.id),
      );
      const gaps: Array<{ binderNo: string; from: number; to: number }> = [];
      const byB = new Map<string, PhysicalItem[]>();
      for (const it of all)
        if (it.binderNo && it.pageFrom !== undefined)
          (byB.get(it.binderNo) ?? byB.set(it.binderNo, []).get(it.binderNo)!).push(it);
      for (const [b, list] of byB) {
        let end = 0;
        for (const it of list) {
          if (it.pageFrom! > end + 1 && end > 0)
            gaps.push({ binderNo: b, from: end + 1, to: it.pageFrom! - 1 });
          end = Math.max(end, it.pageTo ?? it.pageFrom!);
        }
      }
      return { items: all, pageGaps: gaps, count: all.length };
    }
    if (i.op === "remove") {
      const it = rt.store.get<PhysicalItem>(col, i.id);
      if (!it) throw notFound("item not found");
      const p = portfolioOrThrow(ctx, it.portfolioId);
      if (p.state === "verified" || p.state === "archived")
        throw conflict(`portfolio is ${p.state}`);
      ensure(i.reason.trim().length >= 5, "give a reason");
      ensure(
        it.addedBy === ctx.actor.id ||
          ctx.actor.roles.some((r) => ["centre_manager", "programme_coordinator"].includes(r)),
        "only who added it, or a centre manager, can remove it",
      );
      rt.store.delete(col, it.id);
      rt.audit({
        actor: ctx.actor.id,
        action: "physical_index.removed",
        entity: "portfolio",
        entityId: it.portfolioId,
        data: { id: it.id, reason: i.reason },
      });
      return { removed: true };
    }
    const p = portfolioOrThrow(ctx, i.portfolioId);
    if (p.learnerId !== ctx.actor.id && ctx.actor.roles.every((r) => r === "student"))
      throw forbidden("not your portfolio");
    ensure(!["verified", "archived", "withdrawn"].includes(p.state), `portfolio is ${p.state}`);
    ensure(
      i.label.trim().length >= 2 && i.description.trim().length >= 5,
      "give a label and a description",
    );
    ensure(i.custodian.trim().length >= 2, "say who holds it");
    if (i.pageFrom !== undefined) {
      ensure(!!i.binderNo, "page numbers need a binder number");
      const to = i.pageTo ?? i.pageFrom;
      ensure(
        Number.isInteger(i.pageFrom) && Number.isInteger(to) && i.pageFrom >= 1 && to >= i.pageFrom,
        "invalid page range",
      );
      const clash = items(p.id).find(
        (x) =>
          x.binderNo === i.binderNo &&
          x.pageFrom !== undefined &&
          x.pageFrom <= to &&
          i.pageFrom! <= (x.pageTo ?? x.pageFrom),
      );
      if (clash)
        throw conflict(
          `pages overlap with ${clash.label} (${clash.pageFrom}-${clash.pageTo ?? clash.pageFrom})`,
        );
    }
    const id = `PH-${String(rt.store.nextSeq("physical.seq")).padStart(6, "0")}`;
    const it: PhysicalItem = {
      id,
      portfolioId: p.id,
      label: i.label.trim(),
      description: i.description.trim(),
      kind: i.kind,
      binderNo: i.binderNo,
      pageFrom: i.pageFrom,
      pageTo: i.pageTo ?? i.pageFrom,
      shelf: i.shelf,
      criterionIds: i.criterionIds ?? [],
      custodian: i.custodian.trim(),
      addedBy: ctx.actor.id,
      addedAt: ctx.now().toISOString(),
      artefactId: i.artefactId,
    };
    rt.store.put(col, id, it);
    return { item: it };
  },
);
