import { defineService } from "../../core/service";

export interface Performance {
  evidenceId: string;
  date: string;
  observed: boolean;
  supervised: boolean;
  outcome: "competent" | "not_yet";
}
export interface SkillItem {
  id: string;
  unitId: string;
  text: string;
  minPerformances: number;
  critical?: boolean;
  maxAgeDays?: number;
  performances: Performance[];
}
export type SkillStatus =
  | "achieved"
  | "in_progress"
  | "needs_observation"
  | "expired"
  | "not_started";
export interface PracticalSkillsOutput {
  skills: Array<{
    id: string;
    status: SkillStatus;
    countedPerformances: number;
    needed: number;
    lastPerformedOn?: string;
    stale: boolean;
  }>;
  criticalNotAchieved: string[];
  achievedPct: number;
}

/** Tracks required practical skills: only observed, supervised, competent and recent performances count toward the minimum. */
export default defineService<{ skills: SkillItem[]; asOf: string }, PracticalSkillsOutput>(
  {
    code: "POE-MAP-009",
    name: "Maintain required practical skills",
    roles: ["trainer", "internal_assessor", "programme_coordinator", "qa_officer"],
  },
  ({ skills, asOf }) => {
    const now = Date.parse(asOf);
    const rows = skills.map((s) => {
      const dated = [...s.performances].sort((a, b) => a.date.localeCompare(b.date));
      const last = dated[dated.length - 1]?.date;
      const counting = s.performances.filter(
        (p) =>
          p.observed &&
          p.supervised &&
          p.outcome === "competent" &&
          (s.maxAgeDays === undefined || (now - Date.parse(p.date)) / 86400000 <= s.maxAgeDays),
      );
      const qualifying = s.performances.filter(
        (p) => p.observed && p.supervised && p.outcome === "competent",
      );
      let status: SkillStatus = "not_started";
      if (counting.length >= s.minPerformances) status = "achieved";
      else if (counting.length === 0 && qualifying.length > 0)
        status = "expired"; // competent work exists but has aged out of the currency window
      else if (s.performances.length > 0 && s.performances.every((p) => !p.observed))
        status = "needs_observation";
      else if (s.performances.length > 0) status = "in_progress";
      const stale =
        s.maxAgeDays !== undefined && !!last && (now - Date.parse(last)) / 86400000 > s.maxAgeDays;
      return {
        id: s.id,
        status,
        countedPerformances: counting.length,
        needed: s.minPerformances,
        lastPerformedOn: last,
        stale,
      };
    });
    const achieved = rows.filter((r) => r.status === "achieved").length;
    return {
      skills: rows,
      criticalNotAchieved: skills
        .filter((s) => s.critical && rows.find((r) => r.id === s.id)!.status !== "achieved")
        .map((s) => s.id),
      achievedPct: skills.length ? Math.round((achieved / skills.length) * 1000) / 10 : 0,
    };
  },
);
