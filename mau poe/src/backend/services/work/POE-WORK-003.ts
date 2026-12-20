import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    start: string;
    end: string;
    employerId: string;
    supervisorId: string;
    overlapping?: Array<{ start: string; end: string }>;
    minDays?: number;
  },
  { days: number; weeks: number; ok: boolean; problems: string[] }
>(
  {
    code: "POE-WORK-003",
    name: "Record the learner's placement period",
    roles: ["programme_coordinator", "student", "attachment_supervisor"],
    covers: ["POE-WORK-001", "POE-WORK-002"],
  },
  ({ start, end, employerId, supervisorId, overlapping = [], minDays }) => {
    ensure(employerId && supervisorId, "employer and supervisor required");
    const s = new Date(start).getTime();
    const e = new Date(end).getTime();
    ensure(!isNaN(s) && !isNaN(e), "invalid dates");
    const p: string[] = [];
    if (e < s) p.push("end before start");
    const days = Math.floor((e - s) / 86400000) + 1;
    if (minDays && days < minDays) p.push(`placement shorter than ${minDays} days`);
    if (overlapping.some((o) => new Date(o.start).getTime() <= e && new Date(o.end).getTime() >= s))
      p.push("overlaps another placement");
    return {
      days: Math.max(days, 0),
      weeks: Math.round((Math.max(days, 0) / 7) * 10) / 10,
      ok: !p.length,
      problems: p,
    };
  },
);
