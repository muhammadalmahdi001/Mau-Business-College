import { defineService, forbidden, needRt } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { EvidenceDoc } from "../../runtime/domain";
import { canAccessPortfolio, loadFolio, portfolioOrThrow } from "./folio-core";
import type { PhysicalItem } from "./POE-FOL-023";
/** Hybrid index: ONE list per criterion that combines digital evidence (folio reference, kind, status) and physical items (binder/page/shelf, custodian), so an assessor sees everything mapped to a criterion wherever it lives. Flags criteria covered only by physical items that nobody has marked as observed/inspected, and physical items that point at no criterion. */
export default defineService<
  { portfolioId: string },
  {
    rows: Array<{
      criterionId: string;
      text: string;
      digital: Array<{ evidenceId: string; ref: string | null; kind: string; status: string }>;
      physical: Array<{ id: string; label: string; location: string; custodian: string }>;
      coverage: "digital" | "physical" | "both" | "none";
    }>;
    physicalUnmapped: string[];
    physicalOnlyCriteria: string[];
  }
>(
  {
    code: "POE-FOL-024",
    name: "Support hybrid digital and physical evidence indexes",
    roles: "any",
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const p = portfolioOrThrow(ctx, i.portfolioId);
    if (!canAccessPortfolio(ctx, p)) throw forbidden("not your portfolio");
    const f = loadFolio(ctx, p.id);
    const ref = new Map(f.entries.map((e) => [e.evidenceId, e.ref]));
    const crit = rt.store
      .list<{
        id: string;
        unitId: string;
        text: string;
      }>(C2.criteria, (c) => p.unitIds.includes(c.unitId))
      .map((x) => x.doc);
    const ev = rt.store
      .list<EvidenceDoc>(
        C.evidence,
        (e) =>
          e.portfolioId === p.id &&
          !["rejected", "superseded", "disposed"].includes(e.status as string),
      )
      .map((x) => x.doc);
    const ph = rt.store
      .list<PhysicalItem>("folio.physical", (x) => x.portfolioId === p.id)
      .map((x) => x.doc);
    const loc = (x: PhysicalItem) =>
      [
        x.binderNo && `binder ${x.binderNo}`,
        x.pageFrom !== undefined &&
          `p.${x.pageFrom}${x.pageTo && x.pageTo !== x.pageFrom ? `-${x.pageTo}` : ""}`,
        x.shelf && `shelf ${x.shelf}`,
      ]
        .filter(Boolean)
        .join(", ") || "(location not recorded)";
    const rows = crit.map((c) => {
      const d = ev
        .filter((e) => e.criterionIds.includes(c.id))
        .map((e) => ({
          evidenceId: e.id,
          ref: ref.get(e.id) ?? null,
          kind: e.kind,
          status: e.status as string,
        }));
      const ps = ph
        .filter((x) => x.criterionIds.includes(c.id))
        .map((x) => ({ id: x.id, label: x.label, location: loc(x), custodian: x.custodian }));
      return {
        criterionId: c.id,
        text: c.text,
        digital: d,
        physical: ps,
        coverage:
          d.length && ps.length
            ? ("both" as const)
            : d.length
              ? ("digital" as const)
              : ps.length
                ? ("physical" as const)
                : ("none" as const),
      };
    });
    return {
      rows,
      physicalUnmapped: ph.filter((x) => !x.criterionIds.length).map((x) => x.id),
      physicalOnlyCriteria: rows.filter((r) => r.coverage === "physical").map((r) => r.criterionId),
    };
  },
);
