import { defineService } from "../../core/service";
const SCORE: Record<string, number> = { not_yet: 1, developing: 2, mostly: 3, consistent: 4 };
export default defineService<
  {
    observations: Array<{ on: string; level: "not_yet" | "developing" | "mostly" | "consistent" }>;
    plateauWindow?: number;
  },
  {
    trend: "improving" | "declining" | "flat" | "insufficient_data";
    slopePerObservation: number;
    latest?: string;
    plateau: boolean;
    concern: boolean;
  }
>(
  {
    code: "POE-CONT-012",
    name: "Record trainer observations over time",
    roles: ["trainer", "internal_assessor", "programme_coordinator"],
  },
  ({ observations, plateauWindow = 3 }) => {
    const o = [...observations].sort((a, b) => a.on.localeCompare(b.on));
    if (o.length < 3)
      return {
        trend: "insufficient_data",
        slopePerObservation: 0,
        latest: o[o.length - 1]?.level,
        plateau: false,
        concern: false,
      };
    const y = o.map((x) => SCORE[x.level]);
    const n = y.length;
    const xm = (n - 1) / 2;
    const ym = y.reduce((a, b) => a + b, 0) / n;
    const slope =
      y.reduce((a, v, i) => a + (i - xm) * (v - ym), 0) /
      y.reduce((a, _, i) => a + (i - xm) ** 2, 0);
    const tail = y.slice(-plateauWindow);
    const plateau = tail.length >= plateauWindow && tail.every((v) => v === tail[0]) && tail[0] < 4;
    return {
      trend: slope > 0.15 ? "improving" : slope < -0.15 ? "declining" : "flat",
      slopePerObservation: Math.round(slope * 100) / 100,
      latest: o[n - 1].level,
      plateau,
      concern: slope < -0.15 || (plateau && tail[0] <= 2),
    };
  },
);
