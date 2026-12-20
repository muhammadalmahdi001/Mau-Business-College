import { defineService } from "../../core/service";
import type { Criterion, Evidence } from "../../core/types";
export default defineService<
  { criteria: Criterion[]; evidence: Evidence[] },
  {
    columns: Array<{ id: string; code: string; unitId: string }>;
    rows: Array<{ evidenceId: string; title: string; cells: boolean[] }>;
    columnTotals: number[];
  }
>(
  { code: "POE-MAP-023", name: "Display a competency coverage matrix", roles: "any" },
  ({ criteria, evidence }) => {
    const cols = [...criteria].sort(
      (a, b) =>
        a.unitId.localeCompare(b.unitId) ||
        a.code.localeCompare(b.code, undefined, { numeric: true }),
    );
    const rows = evidence
      .filter((e) => !["withdrawn", "superseded"].includes(e.status))
      .map((e) => ({
        evidenceId: e.id,
        title: e.title,
        cells: cols.map((c) => e.criterionIds.includes(c.id)),
      }));
    return {
      columns: cols.map(({ id, code, unitId }) => ({ id, code, unitId })),
      rows,
      columnTotals: cols.map((_, i) => rows.filter((r) => r.cells[i]).length),
    };
  },
);
