import { defineService } from "../../core/service";
export default defineService<
  {
    conditions: Array<{
      id: string;
      unitId: string;
      text: string;
      type: "environment" | "resources" | "supervision" | "time" | "safety";
      mandatory: boolean;
    }>;
    plannedContext: {
      unitId: string;
      setting: string;
      resources: string[];
      supervision: string;
      timeAllowedMin: number;
    };
  },
  { unmet: Array<{ id: string; reason: string }>; allMandatoryMet: boolean }
>(
  {
    code: "POE-MAP-011",
    name: "Maintain required assessment conditions",
    roles: ["programme_coordinator", "qa_officer", "internal_assessor", "trainer"],
  },
  ({ conditions, plannedContext: c }) => {
    const unmet: Array<{ id: string; reason: string }> = [];
    for (const k of conditions.filter((x) => x.unitId === c.unitId)) {
      const t = k.text.toLowerCase();
      let ok = true;
      if (k.type === "resources")
        ok =
          c.resources.some((r) => t.includes(r.toLowerCase())) ||
          c.resources.some((r) => r.toLowerCase().includes(t.slice(0, 12)));
      if (k.type === "environment") ok = t.includes(c.setting.toLowerCase());
      if (k.type === "supervision") ok = t.includes(c.supervision.toLowerCase());
      if (k.type === "time") {
        const m = t.match(/(\d+)\s*(min|minute)/);
        ok = !m || c.timeAllowedMin >= Number(m[1]);
      }
      if (!ok) unmet.push({ id: k.id, reason: `${k.type} condition not evidently met: ${k.text}` });
    }
    return {
      unmet,
      allMandatoryMet: !unmet.some((u) => conditions.find((c2) => c2.id === u.id)?.mandatory),
    };
  },
);
