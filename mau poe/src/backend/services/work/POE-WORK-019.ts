import { defineService } from "../../core/service";
export default defineService<
  {
    learner: Array<{ date: string; hours: number; tasks: string[] }>;
    supervisor: Array<{ date: string; hours: number; tasks: string[] }>;
    hourToleranceH?: number;
  },
  Array<{
    date: string;
    type: "missing_supervisor_record" | "missing_learner_record" | "hours_differ" | "tasks_differ";
    detail: string;
  }>
>(
  {
    code: "POE-WORK-019",
    name: "Support discrepancies between learner and supervisor records",
    roles: ["internal_assessor", "programme_coordinator", "attachment_supervisor", "trainer"],
  },
  ({ learner, supervisor, hourToleranceH = 0.5 }) => {
    const sm = new Map(supervisor.map((s) => [s.date, s]));
    const lm = new Map(learner.map((l) => [l.date, l]));
    const out: Array<{
      date: string;
      type:
        | "missing_supervisor_record"
        | "missing_learner_record"
        | "hours_differ"
        | "tasks_differ";
      detail: string;
    }> = [];
    for (const l of learner) {
      const s = sm.get(l.date);
      if (!s) {
        out.push({
          date: l.date,
          type: "missing_supervisor_record",
          detail: "learner logged work with no supervisor record",
        });
        continue;
      }
      if (Math.abs(s.hours - l.hours) > hourToleranceH)
        out.push({
          date: l.date,
          type: "hours_differ",
          detail: `learner ${l.hours}h vs supervisor ${s.hours}h`,
        });
      const lt = new Set(l.tasks.map((t) => t.toLowerCase()));
      if (s.tasks.length && !s.tasks.some((t) => lt.has(t.toLowerCase())))
        out.push({ date: l.date, type: "tasks_differ", detail: "no task overlap between records" });
    }
    for (const s of supervisor)
      if (!lm.has(s.date))
        out.push({
          date: s.date,
          type: "missing_learner_record",
          detail: "supervisor record without learner log",
        });
    return out.sort((a, b) => a.date.localeCompare(b.date));
  },
);
