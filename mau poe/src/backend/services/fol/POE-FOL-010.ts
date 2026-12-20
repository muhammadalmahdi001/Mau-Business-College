import { defineService, needRt } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { EvidenceDoc } from "../../runtime/domain";
import { canAccessPortfolio, loadFolio, portfolioOrThrow } from "./folio-core";
export type OrderBy = "unit" | "criterion" | "date" | "task" | "folio";
/** Orders a portfolio's evidence by unit, criterion, collection date, assessment task or folio number. An item mapped to several criteria/units appears once under each (grouped view) or once under its first (flat view) — never silently dropped. Ties are broken by folio number then id so the order is deterministic and the same on every device. */
export default defineService<
  { portfolioId: string; by: OrderBy; direction?: "asc" | "desc"; grouped?: boolean },
  {
    by: OrderBy;
    groups: Array<{ key: string; label: string; evidenceIds: string[] }>;
    unplaced: string[];
    total: number;
  }
>(
  {
    code: "POE-FOL-010",
    name: "Support ordering by unit, criterion, date or assessment task",
    roles: "any",
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const p = portfolioOrThrow(ctx, i.portfolioId);
    if (!canAccessPortfolio(ctx, p)) return { by: i.by, groups: [], unplaced: [], total: 0 };
    const f = loadFolio(ctx, p.id);
    const no = new Map(f.entries.map((e) => [e.evidenceId, e.folioNo]));
    const crit = new Map(
      rt.store
        .list<{ id: string; unitId: string; text: string }>(C2.criteria)
        .map((x) => [x.id, x.doc]),
    );
    const tasks = rt.store
      .list<{ id: string; title: string; criterionIds: string[] }>(C2.tasks)
      .map((x) => x.doc);
    const evs = rt.store
      .list<EvidenceDoc>(
        C.evidence,
        (e) =>
          e.portfolioId === p.id &&
          !["rejected", "superseded", "disposed"].includes(e.status as string),
      )
      .map((x) => x.doc);
    const cmp = (a: EvidenceDoc, b: EvidenceDoc) =>
      (no.get(a.id) ?? 1e9) - (no.get(b.id) ?? 1e9) || a.id.localeCompare(b.id);
    const dir = i.direction === "desc" ? -1 : 1;
    const keysOf = (e: EvidenceDoc): Array<{ key: string; label: string }> =>
      i.by === "date"
        ? [{ key: e.collectedAt.slice(0, 10), label: e.collectedAt.slice(0, 10) }]
        : i.by === "folio"
          ? [
              {
                key: String(no.get(e.id) ?? 999999).padStart(6, "0"),
                label: no.has(e.id) ? `F${String(no.get(e.id)).padStart(3, "0")}` : "unnumbered",
              },
            ]
          : i.by === "criterion"
            ? e.criterionIds.map((c) => ({ key: c, label: crit.get(c)?.text ?? c }))
            : i.by === "unit"
              ? [
                  ...new Set(
                    e.criterionIds.map((c) => crit.get(c)?.unitId).filter(Boolean) as string[],
                  ),
                ].map((u) => ({ key: u, label: u }))
              : tasks
                  .filter((t) => t.criterionIds.some((c) => e.criterionIds.includes(c)))
                  .map((t) => ({ key: t.id, label: t.title }));
    const groups = new Map<string, { label: string; ids: EvidenceDoc[] }>();
    const unplaced: string[] = [];
    for (const e of evs) {
      const ks = keysOf(e);
      if (!ks.length) {
        unplaced.push(e.id);
        continue;
      }
      for (const k of i.grouped === false ? ks.slice(0, 1) : ks) {
        const g = groups.get(k.key) ?? { label: k.label, ids: [] };
        g.ids.push(e);
        groups.set(k.key, g);
      }
    }
    const out = [...groups]
      .sort((a, b) => a[0].localeCompare(b[0]) * dir)
      .map(([key, g]) => ({
        key,
        label: g.label,
        evidenceIds: g.ids
          .sort((a, b) =>
            i.by === "date" ? a.collectedAt.localeCompare(b.collectedAt) * dir : cmp(a, b),
          )
          .map((e) => e.id),
      }));
    return { by: i.by, groups: out, unplaced: unplaced.sort(), total: evs.length };
  },
);
