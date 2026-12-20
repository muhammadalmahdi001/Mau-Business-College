import { defineService } from "../../core/service";
export default defineService<
  {
    poe: Array<{ learnerId: string; unitId: string; outcome: string; status: string }>;
    gradebook: Array<{ learnerId: string; unitId: string; outcome: string }>;
  },
  {
    consistent: number;
    mismatches: Array<{ learnerId: string; unitId: string; poe: string; gradebook: string }>;
    missingInGradebook: Array<{ learnerId: string; unitId: string }>;
    missingInPoe: Array<{ learnerId: string; unitId: string }>;
  }
>(
  {
    code: "POE-DEC-017",
    name: "Reconcile PoE decisions with the official gradebook",
    roles: ["registrar", "qa_officer", "institution_admin"],
    covers: ["POE-DEC-018", "POE-INT-024"],
  },
  ({ poe, gradebook }) => {
    const k = (a: { learnerId: string; unitId: string }) => `${a.learnerId}|${a.unitId}`;
    const g = new Map(gradebook.map((x) => [k(x), x]));
    const finals = poe.filter((p) => p.status === "final");
    const pk = new Set(finals.map(k));
    const mism: Array<{ learnerId: string; unitId: string; poe: string; gradebook: string }> = [];
    const miss: Array<{ learnerId: string; unitId: string }> = [];
    let ok = 0;
    for (const p of finals) {
      const x = g.get(k(p));
      if (!x) miss.push({ learnerId: p.learnerId, unitId: p.unitId });
      else if (x.outcome !== p.outcome)
        mism.push({
          learnerId: p.learnerId,
          unitId: p.unitId,
          poe: p.outcome,
          gradebook: x.outcome,
        });
      else ok++;
    }
    return {
      consistent: ok,
      mismatches: mism,
      missingInGradebook: miss,
      missingInPoe: gradebook
        .filter((x) => !pk.has(k(x)))
        .map((x) => ({ learnerId: x.learnerId, unitId: x.unitId })),
    };
  },
);
