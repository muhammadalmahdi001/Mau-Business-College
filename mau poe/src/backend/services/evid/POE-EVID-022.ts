import { defineService } from "../../core/service";
import { Problems, words } from "../../core/validate";
export default defineService<
  {
    entry: {
      date: string;
      startTime: string;
      endTime: string;
      tasks: Array<{ description: string; skillsUsed: string[] }>;
      supervisorSigned: boolean;
      enteredOn: string;
    };
    placement: { start: string; end: string; dailyMaxHours?: number };
  },
  { valid: boolean; problems: string[]; hours: number; late: boolean }
>(
  {
    code: "POE-EVID-022",
    name: "Capture workplace logs and activity records",
    roles: ["student", "attachment_supervisor"],
  },
  ({ entry: e, placement: pl }) => {
    const p = new Problems();
    const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const hrs = Math.round(((m(e.endTime) - m(e.startTime)) / 60) * 100) / 100;
    p.check(e.date >= pl.start && e.date <= pl.end, "entry date outside the placement");
    p.check(
      hrs > 0 && hrs <= (pl.dailyMaxHours ?? 10),
      `hours must be between 0 and ${pl.dailyMaxHours ?? 10}`,
    );
    p.check(
      e.tasks.length > 0 && e.tasks.every((t) => words(t.description) >= 5),
      "describe each task in at least 5 words",
    );
    p.check(
      e.tasks.every((t) => t.skillsUsed.length > 0),
      "name the skills used for each task",
    );
    p.check(e.enteredOn >= e.date, "entered before the date it describes");
    const late = (Date.parse(e.enteredOn) - Date.parse(e.date)) / 86400000 > 7;
    return { valid: p.ok, problems: p.list, hours: hrs, late };
  },
);
