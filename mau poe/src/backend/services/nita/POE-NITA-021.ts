import { defineService } from "../../core/service";
export default defineService<
  {
    items: Array<{
      id: string;
      kind: "material" | "equipment";
      issued: number;
      returned: number;
      expectedConsumption?: number;
      tolerancePct?: number;
    }>;
  },
  {
    lines: Array<{
      id: string;
      consumed: number;
      variancePct: number | null;
      flag: "ok" | "excess_use" | "not_returned" | "returned_more_than_issued";
    }>;
    allReturnedOrAccounted: boolean;
  }
>(
  {
    code: "POE-NITA-021",
    name: "Support materials and equipment records where relevant",
    roles: ["internal_assessor", "trainer", "centre_manager"],
  },
  ({ items }) => {
    const lines = items.map((i) => {
      if (i.returned > i.issued)
        return {
          id: i.id,
          consumed: 0,
          variancePct: null,
          flag: "returned_more_than_issued" as const,
        };
      const consumed = i.issued - i.returned;
      if (i.kind === "equipment")
        return {
          id: i.id,
          consumed,
          variancePct: null,
          flag: consumed > 0 ? ("not_returned" as const) : ("ok" as const),
        };
      const v = i.expectedConsumption
        ? Math.round(((consumed - i.expectedConsumption) / i.expectedConsumption) * 1000) / 10
        : null;
      return {
        id: i.id,
        consumed,
        variancePct: v,
        flag: v !== null && v > (i.tolerancePct ?? 10) ? ("excess_use" as const) : ("ok" as const),
      };
    });
    return { lines, allReturnedOrAccounted: lines.every((l) => l.flag === "ok") };
  },
);
