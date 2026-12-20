import { defineService, ensure } from "../../core/service";
export default defineService<
  { records: Array<Record<string, string>>; groupBy: string[]; minCell?: number },
  {
    groups: Array<{ key: Record<string, string>; count: number }>;
    suppressed: number;
    suppressedTotal: number;
    note: string;
  }
>(
  {
    code: "POE-REP-025",
    name: "Support privacy-safe aggregate reporting",
    roles: ["qa_officer", "programme_coordinator", "registrar", "institution_admin", "auditor"],
    covers: ["POE-ACC-015"],
  },
  ({ records, groupBy, minCell = 5 }) => {
    ensure(groupBy.length > 0, "groupBy required");
    ensure(minCell >= 2, "minimum cell size must be >= 2");
    const m = new Map<string, { key: Record<string, string>; count: number }>();
    for (const r of records) {
      const key = Object.fromEntries(groupBy.map((g) => [g, r[g] ?? ""]));
      const k = JSON.stringify(key);
      const e = m.get(k) ?? { key, count: 0 };
      e.count++;
      m.set(k, e);
    }
    const all = [...m.values()];
    const shown = all.filter((g) => g.count >= minCell);
    const hid = all.filter((g) => g.count < minCell);
    return {
      groups: shown.sort((a, b) => b.count - a.count),
      suppressed: hid.length,
      suppressedTotal: hid.reduce((a, g) => a + g.count, 0),
      note: `groups smaller than ${minCell} are suppressed`,
    };
  },
);
