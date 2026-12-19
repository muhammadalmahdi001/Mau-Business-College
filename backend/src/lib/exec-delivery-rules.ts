// B3 DIR-003 / DIR-004 — programme delivery and retention figures from plain counts. Pure.
import { pct } from "./exec-math.js";

export type StudentFact = { programmeId: string; intake: string; status: string };
export type EnrolFact = { programmeId: string; status: string };
export const LEFT = ["WITHDRAWN", "EXCLUDED"] as const;
export const STAYED = ["ACTIVE", "ON_LEAVE", "SUSPENDED", "GRADUATED"] as const;

export type DeliveryLine = {
  programmeId: string;
  name: string;
  active: number;
  graduated: number;
  left: number;
  unitsCompleted: number;
  unitsFailed: number;
  unitsWithdrawn: number;
  unitsInProgress: number;
  passPct: number;
  flag: string;
};
export function deliveryLines(
  students: StudentFact[],
  enrols: EnrolFact[],
  names: Map<string, string>,
): DeliveryLine[] {
  const ids = [
    ...new Set([...students.map((s) => s.programmeId), ...enrols.map((e) => e.programmeId)]),
  ];
  return ids
    .map((id) => {
      const s = students.filter((x) => x.programmeId === id);
      const e = enrols.filter((x) => x.programmeId === id);
      const c = (st: string) => e.filter((x) => x.status === st).length;
      const decided = c("completed") + c("failed");
      const passPct = pct(c("completed"), decided);
      const left = s.filter((x) => (LEFT as readonly string[]).includes(x.status)).length;
      const flag =
        decided >= 20 && passPct < 60
          ? "Low pass rate"
          : s.length >= 10 && pct(left, s.length) >= 25
            ? "High attrition"
            : "";
      return {
        programmeId: id,
        name: names.get(id) ?? "Programme",
        active: s.filter((x) => x.status === "ACTIVE").length,
        graduated: s.filter((x) => x.status === "GRADUATED").length,
        left,
        unitsCompleted: c("completed"),
        unitsFailed: c("failed"),
        unitsWithdrawn: c("withdrawn"),
        unitsInProgress: c("in_progress"),
        passPct,
        flag,
      };
    })
    .sort((a, b) => b.active - a.active);
}

export type RetentionLine = {
  intake: string;
  students: number;
  stayed: number;
  left: number;
  retentionPct: number;
  band: "good" | "watch" | "poor";
};
export function retentionByIntake(students: StudentFact[], programmeId?: string): RetentionLine[] {
  const list = programmeId ? students.filter((s) => s.programmeId === programmeId) : students;
  const intakes = [...new Set(list.map((s) => s.intake))].sort().reverse();
  return intakes.map((intake) => {
    const mine = list.filter((s) => s.intake === intake);
    const left = mine.filter((s) => (LEFT as readonly string[]).includes(s.status)).length;
    const retentionPct = pct(mine.length - left, mine.length);
    return {
      intake,
      students: mine.length,
      stayed: mine.length - left,
      left,
      retentionPct,
      band: retentionPct >= 90 ? "good" : retentionPct >= 75 ? "watch" : "poor",
    };
  });
}

/** Cells with fewer than this many students are reported as "fewer than 5" so no individual can be picked out. */
export const SMALL = 5;
export const guardCell = (n: number): number | string =>
  n > 0 && n < SMALL ? `fewer than ${SMALL}` : n;
