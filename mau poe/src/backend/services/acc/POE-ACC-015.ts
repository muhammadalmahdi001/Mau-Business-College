import { defineService } from "../../core/service";
/** Report safety for accommodation data: strips or generalises accommodation details before they enter any general report or export. Rows keep the effective operational flag ("extra time applied") only when the viewer role needs it; names of conditions, summaries, evidence references and approvers never pass. Also small-cell suppression: counts below a threshold are hidden so individuals cannot be inferred. */
const KEYS =
  /accommodation|disabilit|condition|diagnos|medical|support_need|special_need|adjustment_reason|evidenceRef|summary/i;
export default defineService<
  {
    rows: Array<Record<string, unknown>>;
    viewerRole: string;
    suppressBelow?: number;
    groupBy?: string;
  },
  {
    rows: Array<Record<string, unknown>>;
    removedFields: string[];
    suppressedGroups: string[];
    groupCounts?: Record<string, number | "<n">;
  }
>(
  {
    code: "POE-ACC-015",
    name: "Avoid exposing sensitive accommodation details in general reports",
    roles: "any",
  },
  ({ rows, viewerRole, suppressBelow = 5, groupBy }) => {
    const removed = new Set<string>();
    const needFlag = [
      "internal_assessor",
      "trainer",
      "external_assessor",
      "centre_manager",
      "rpl_assessor",
    ].includes(viewerRole);
    const out = rows.map((r) => {
      const o: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(r)) {
        if (k === "extraTimeFactor" || k === "accommodationApplied") {
          if (needFlag) o.accommodationApplied = k === "extraTimeFactor" ? Number(v) > 1 : !!v;
          else removed.add(k);
          continue;
        }
        if (KEYS.test(k)) {
          removed.add(k);
          continue;
        }
        o[k] = v;
      }
      return o;
    });
    let groupCounts: Record<string, number | "<n"> | undefined;
    const supp: string[] = [];
    if (groupBy) {
      const c: Record<string, number> = {};
      for (const r of rows)
        if (
          r.accommodationApplied ||
          (typeof r.extraTimeFactor === "number" && r.extraTimeFactor > 1)
        ) {
          const g = String(r[groupBy] ?? "unknown");
          c[g] = (c[g] ?? 0) + 1;
        }
      groupCounts = {};
      for (const [g, n] of Object.entries(c)) {
        if (n < suppressBelow) {
          groupCounts[g] = "<n";
          supp.push(g);
        } else groupCounts[g] = n;
      }
    }
    return { rows: out, removedFields: [...removed].sort(), suppressedGroups: supp, groupCounts };
  },
);
