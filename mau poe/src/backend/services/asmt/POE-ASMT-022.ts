import { defineService } from "../../core/service";
import { round1 } from "../../core/validate";
/** Classical item analysis from a pilot: facility (difficulty) and discrimination (upper vs lower 27%). */
export default defineService<
  {
    items: string[];
    responses: Array<{ learnerId: string; correct: Record<string, boolean> }>;
    facilityRange?: [number, number];
    minDiscrimination?: number;
  },
  {
    n: number;
    items: Array<{ id: string; facility: number; discrimination: number; flags: string[] }>;
    flagged: string[];
    usable: boolean;
  }
>(
  {
    code: "POE-ASMT-022",
    name: "Support pilot-test records where applicable",
    roles: ["internal_verifier", "qa_officer", "trainer"],
  },
  ({ items, responses, facilityRange = [0.2, 0.9], minDiscrimination = 0.2 }) => {
    const n = responses.length;
    if (n < 10) return { n, items: [], flagged: [], usable: false };
    const scored = responses
      .map((r) => ({ r, s: items.filter((i) => r.correct[i]).length }))
      .sort((a, b) => b.s - a.s);
    const k = Math.max(1, Math.round(n * 0.27));
    const up = scored.slice(0, k);
    const lo = scored.slice(-k);
    const out = items.map((id) => {
      const f = responses.filter((r) => r.correct[id]).length / n;
      const d =
        up.filter((x) => x.r.correct[id]).length / k - lo.filter((x) => x.r.correct[id]).length / k;
      const flags: string[] = [];
      if (f < facilityRange[0]) flags.push("too_hard");
      if (f > facilityRange[1]) flags.push("too_easy");
      if (d < minDiscrimination)
        flags.push(d < 0 ? "negative_discrimination" : "weak_discrimination");
      return {
        id,
        facility: Math.round(f * 100) / 100,
        discrimination: Math.round(d * 100) / 100,
        flags,
      };
    });
    const flagged = out.filter((i) => i.flags.length).map((i) => i.id);
    return { n, items: out, flagged, usable: round1((flagged.length / items.length) * 100) <= 20 };
  },
);
