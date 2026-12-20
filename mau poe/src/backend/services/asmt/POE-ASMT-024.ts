import { defineService, needRt } from "../../core/service";
import { C2 } from "../../runtime/collections";
import type { TaskDoc } from "./POE-ASMT-007";
/** Assessment-method matrix: criteria (rows) × methods (columns) with the number of active tasks in each cell, built from the live task mapping. Flags criteria assessed by a single method (fragile validity), methods that dominate (> maxSharePct of all mappings), and criteria with none; the matrix can be returned as CSV for the awarding body. */
export default defineService<
  { unitId: string; maxSharePct?: number; format?: "json" | "csv" },
  {
    methods: string[];
    rows: Array<{
      criterionId: string;
      text: string;
      counts: Record<string, number>;
      total: number;
    }>;
    singleMethod: string[];
    unassessed: string[];
    dominantMethods: Array<{ method: string; sharePct: number }>;
    csv?: string;
  }
>(
  {
    code: "POE-ASMT-024",
    name: "Support assessment-method matrices",
    roles: [
      "programme_coordinator",
      "internal_assessor",
      "qa_officer",
      "internal_verifier",
      "external_verifier",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const crit = rt.store
      .list<{ id: string; unitId: string; text: string }>(C2.criteria, (c) => c.unitId === i.unitId)
      .map((x) => x.doc);
    const tasks = rt.store
      .list<TaskDoc>(C2.tasks, (t) => t.unitId === i.unitId && !t.retired)
      .map((x) => x.doc);
    const methods = [...new Set(tasks.map((t) => t.method))].sort();
    const rows = crit.map((c) => {
      const counts: Record<string, number> = Object.fromEntries(methods.map((m) => [m, 0]));
      for (const t of tasks) if (t.criterionIds.includes(c.id)) counts[t.method]++;
      return {
        criterionId: c.id,
        text: c.text,
        counts,
        total: Object.values(counts).reduce((a, b) => a + b, 0),
      };
    });
    const all = rows.reduce((n, r) => n + r.total, 0);
    const lim = i.maxSharePct ?? 60;
    const dom = methods
      .map((m) => ({
        method: m,
        sharePct: all ? Math.round((rows.reduce((n, r) => n + r.counts[m], 0) / all) * 100) : 0,
      }))
      .filter((x) => x.sharePct > lim);
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    return {
      methods,
      rows,
      singleMethod: rows
        .filter((r) => Object.values(r.counts).filter((n) => n > 0).length === 1)
        .map((r) => r.criterionId),
      unassessed: rows.filter((r) => !r.total).map((r) => r.criterionId),
      dominantMethods: dom,
      csv:
        i.format === "csv"
          ? [
              ["criterion", "text", ...methods].map(q).join(","),
              ...rows.map((r) =>
                [r.criterionId, r.text, ...methods.map((m) => r.counts[m])]
                  .map((x) => (typeof x === "number" ? String(x) : q(x)))
                  .join(","),
              ),
            ].join("\r\n")
          : undefined,
    };
  },
);
