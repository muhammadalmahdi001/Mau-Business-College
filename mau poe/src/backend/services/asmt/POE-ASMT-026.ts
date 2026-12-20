import { defineService } from "../../core/service";
export default defineService<
  {
    criteria: Array<{ id: string; code: string; text: string }>;
    criticalAspects?: string[];
    conditions?: string[];
  },
  {
    items: Array<{
      id: string;
      label: string;
      critical: boolean;
      kind: "criterion" | "critical_aspect" | "condition";
    }>;
    count: number;
  }
>(
  {
    code: "POE-ASMT-026",
    name: "Support assessor checklists",
    roles: ["trainer", "internal_assessor", "qa_officer"],
  },
  ({ criteria, criticalAspects = [], conditions = [] }) => {
    const items = [
      ...criteria.map((c) => ({
        id: `crit:${c.id}`,
        label: `${c.code} ${c.text}`,
        critical: false,
        kind: "criterion" as const,
      })),
      ...criticalAspects.map((t, i) => ({
        id: `aspect:${i + 1}`,
        label: t,
        critical: true,
        kind: "critical_aspect" as const,
      })),
      ...conditions.map((t, i) => ({
        id: `cond:${i + 1}`,
        label: `Condition met: ${t}`,
        critical: false,
        kind: "condition" as const,
      })),
    ];
    return { items, count: items.length };
  },
);
