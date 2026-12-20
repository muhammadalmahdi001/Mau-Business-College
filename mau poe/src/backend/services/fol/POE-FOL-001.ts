import { defineService } from "../../core/service";
export interface Item {
  evidenceId: string;
  title: string;
  unitId: string;
  unitCode: string;
  criterionCodes: string[];
  taskId?: string;
  collectedAt: string;
}
export default defineService<
  {
    items: Item[];
    orderBy: "unit" | "criterion" | "date" | "task";
    physicalRefs?: Record<string, string>;
  },
  Array<{
    folio: number;
    ref: string;
    evidenceId: string;
    title: string;
    unitCode: string;
    criteria: string[];
    location: "digital" | "physical";
    physicalRef?: string;
  }>
>(
  {
    code: "POE-FOL-001",
    name: "Generate an ordered portfolio index",
    roles: "any",
    covers: ["POE-FOL-007", "POE-FOL-008", "POE-FOL-010", "POE-FOL-023", "POE-FOL-024"],
  },
  ({ items, orderBy, physicalRefs = {} }) => {
    const key = (i: Item) =>
      orderBy === "unit"
        ? i.unitCode
        : orderBy === "criterion"
          ? ([...i.criterionCodes].sort()[0] ?? "~")
          : orderBy === "task"
            ? (i.taskId ?? "~")
            : i.collectedAt;
    const s = [...items].sort(
      (a, b) =>
        key(a).localeCompare(key(b), undefined, { numeric: true }) ||
        a.collectedAt.localeCompare(b.collectedAt) ||
        a.evidenceId.localeCompare(b.evidenceId),
    );
    return s.map((i, n) => ({
      folio: n + 1,
      ref: `F${String(n + 1).padStart(3, "0")}`,
      evidenceId: i.evidenceId,
      title: i.title,
      unitCode: i.unitCode,
      criteria: [...i.criterionCodes].sort(),
      location: physicalRefs[i.evidenceId] ? ("physical" as const) : ("digital" as const),
      physicalRef: physicalRefs[i.evidenceId],
    }));
  },
);
