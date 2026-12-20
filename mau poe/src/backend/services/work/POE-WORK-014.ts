import { defineService } from "../../core/service";
export default defineService<
  {
    visits: Array<{
      id: string;
      assessorId: string;
      employerId: string;
      date: string;
      startTime: string;
      durationMin: number;
      learnerIds: string[];
    }>;
    placements: Array<{ learnerId: string; employerId: string; start: string; end: string }>;
    minVisitsPerPlacement?: number;
    intervalMaxDays?: number;
  },
  { problems: string[]; learnersBelowMinimum: string[]; longestGapDays: Record<string, number> }
>(
  {
    code: "POE-WORK-014",
    name: "Support workplace assessment visits",
    roles: ["programme_coordinator", "internal_assessor", "centre_manager"],
  },
  ({ visits, placements, minVisitsPerPlacement = 1, intervalMaxDays }) => {
    const problems: string[] = [];
    const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    for (const v of visits) {
      for (const l of v.learnerIds) {
        const pl = placements.find((p) => p.learnerId === l && p.employerId === v.employerId);
        if (!pl) problems.push(`${v.id}: ${l} is not placed at ${v.employerId}`);
        else if (v.date < pl.start || v.date > pl.end)
          problems.push(`${v.id}: visit outside ${l}'s placement`);
      }
    }
    for (let i = 0; i < visits.length; i++)
      for (let j = i + 1; j < visits.length; j++) {
        const a = visits[i];
        const b = visits[j];
        if (
          a.assessorId === b.assessorId &&
          a.date === b.date &&
          toMin(a.startTime) < toMin(b.startTime) + b.durationMin &&
          toMin(b.startTime) < toMin(a.startTime) + a.durationMin
        )
          problems.push(`${a.id}/${b.id}: assessor double-booked`);
      }
    const below: string[] = [];
    const gaps: Record<string, number> = {};
    for (const p of placements) {
      const ds = visits
        .filter((v) => v.learnerIds.includes(p.learnerId))
        .map((v) => v.date)
        .sort();
      if (ds.length < minVisitsPerPlacement) below.push(p.learnerId);
      const pts = [p.start, ...ds, p.end];
      gaps[p.learnerId] = Math.max(
        ...pts.slice(1).map((d, i) => Math.floor((Date.parse(d) - Date.parse(pts[i])) / 86400000)),
      );
      if (intervalMaxDays && gaps[p.learnerId] > intervalMaxDays)
        problems.push(
          `${p.learnerId}: ${gaps[p.learnerId]} days without a visit exceeds ${intervalMaxDays}`,
        );
    }
    return { problems, learnersBelowMinimum: below, longestGapDays: gaps };
  },
);
