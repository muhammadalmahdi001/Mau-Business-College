import { defineService } from "../../core/service";
export default defineService<
  {
    criteria: Array<{ id: string; code: string; unitId: string }>;
    folio: Array<{ ref: string; evidenceId: string; criterionIds: string[] }>;
  },
  Array<{ criterionCode: string; unitId: string; refs: string[] }>
>(
  { code: "POE-FOL-006", name: "Generate criterion-level evidence indexes", roles: "any" },
  ({ criteria, folio }) =>
    [...criteria]
      .sort(
        (a, b) =>
          a.unitId.localeCompare(b.unitId) ||
          a.code.localeCompare(b.code, undefined, { numeric: true }),
      )
      .map((c) => ({
        criterionCode: c.code,
        unitId: c.unitId,
        refs: folio
          .filter((f) => f.criterionIds.includes(c.id))
          .map((f) => f.ref)
          .sort(),
      })),
);
