import { defineService } from "../../core/service";
export default defineService<
  {
    learnerFirstName: string;
    missing: Array<{ unitCode: string; criteriaCount: number }>;
    maxUnitsListed?: number;
  },
  { send: boolean; subject: string; body: string; totalMissingCriteria: number }
>(
  { code: "POE-NOT-002", name: "Notify learners of missing required evidence", roles: "any" },
  ({ learnerFirstName, missing, maxUnitsListed = 5 }) => {
    const total = missing.reduce((a, m) => a + m.criteriaCount, 0);
    if (!total) return { send: false, subject: "", body: "", totalMissingCriteria: 0 };
    const listed = missing
      .slice(0, maxUnitsListed)
      .map((m) => `${m.unitCode} (${m.criteriaCount})`)
      .join(", ");
    const more =
      missing.length > maxUnitsListed ? ` and ${missing.length - maxUnitsListed} more unit(s)` : "";
    return {
      send: true,
      subject: "Evidence still needed for your portfolio",
      body: `Hello ${learnerFirstName}, evidence is still needed for ${total} criteria: ${listed}${more}.`,
      totalMissingCriteria: total,
    };
  },
);
