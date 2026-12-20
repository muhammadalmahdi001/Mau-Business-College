import { defineService } from "../../core/service";
export interface UnitCode {
  code: string;
  title: string;
  status: "active" | "withdrawn";
  elements?: string[];
}
/** Maps a portfolio's tasks to competency-unit codes from the registry the college imported. Flags unknown/withdrawn codes, tasks with no unit, units with no task, and codes that look mistyped (closest registry code). */
export default defineService<
  {
    registry: UnitCode[];
    tasks: Array<{ id: string; title: string; unitCodes: string[] }>;
    requiredUnits: string[];
  },
  {
    mapped: Array<{ taskId: string; units: string[] }>;
    unknown: Array<{ taskId: string; code: string; didYouMean?: string }>;
    withdrawn: Array<{ taskId: string; code: string }>;
    unmappedTasks: string[];
    unitsWithoutTask: string[];
    complete: boolean;
  }
>(
  {
    code: "POE-CDACC-003",
    name: "Map portfolios to applicable CDACC competency-unit codes",
    roles: ["programme_coordinator", "trainer", "internal_assessor", "qa_officer"],
  },
  ({ registry, tasks, requiredUnits }) => {
    const by = new Map(registry.map((u) => [u.code.toUpperCase().replace(/\s+/g, ""), u]));
    const lev = (a: string, b: string) => {
      const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
      for (let j = 1; j <= b.length; j++) d[0][j] = j;
      for (let i = 1; i <= a.length; i++)
        for (let j = 1; j <= b.length; j++)
          d[i][j] = Math.min(
            d[i - 1][j] + 1,
            d[i][j - 1] + 1,
            d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
          );
      return d[a.length][b.length];
    };
    const mapped: Array<{ taskId: string; units: string[] }> = [];
    const unknown: Array<{ taskId: string; code: string; didYouMean?: string }> = [];
    const withdrawn: Array<{ taskId: string; code: string }> = [];
    const used = new Set<string>();
    const un: string[] = [];
    for (const t of tasks) {
      const ok: string[] = [];
      for (const raw of t.unitCodes) {
        const k = raw.toUpperCase().replace(/\s+/g, "");
        const u = by.get(k);
        if (!u) {
          let best: string | undefined;
          let bd = 3;
          for (const c of by.keys()) {
            const d = lev(k, c);
            if (d < bd) {
              bd = d;
              best = by.get(c)!.code;
            }
          }
          unknown.push({ taskId: t.id, code: raw, didYouMean: best });
        } else if (u.status === "withdrawn") withdrawn.push({ taskId: t.id, code: u.code });
        else {
          ok.push(u.code);
          used.add(u.code);
        }
      }
      if (!ok.length) un.push(t.id);
      mapped.push({ taskId: t.id, units: [...new Set(ok)] });
    }
    const without = requiredUnits.filter(
      (u) => !used.has(by.get(u.toUpperCase().replace(/\s+/g, ""))?.code ?? u),
    );
    return {
      mapped,
      unknown,
      withdrawn,
      unmappedTasks: un,
      unitsWithoutTask: without,
      complete: !unknown.length && !withdrawn.length && !un.length && !without.length,
    };
  },
);
