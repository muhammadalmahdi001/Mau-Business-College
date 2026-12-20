import { defineService } from "../../core/service";
export interface SupervisorRecord {
  id: string;
  name: string;
  qualification?: string;
  yearsExperience?: number;
  activeFrom: string;
  activeTo?: string;
  employer: string;
}
/** Every workplace observation needs a supervisor who was in post at the time, with enough experience, and who is not the learner. Returns the observations that are not covered. */
export default defineService<
  {
    supervisors: SupervisorRecord[];
    observations: Array<{
      id: string;
      on: string;
      supervisorId?: string;
      learnerId: string;
      employer?: string;
    }>;
    minYears?: number;
  },
  {
    covered: string[];
    uncovered: Array<{ id: string; reason: string }>;
    supervisorLoad: Record<string, number>;
  }
>(
  {
    code: "POE-NITA-015",
    name: "Support supervisor records where applicable",
    roles: ["programme_coordinator", "qa_officer", "attachment_supervisor", "centre_manager"],
  },
  ({ supervisors, observations, minYears = 2 }) => {
    const by = new Map(supervisors.map((s) => [s.id, s]));
    const covered: string[] = [];
    const unc: Array<{ id: string; reason: string }> = [];
    const load: Record<string, number> = {};
    for (const o of observations) {
      const s = o.supervisorId ? by.get(o.supervisorId) : undefined;
      const day = o.on.slice(0, 10);
      const reason = !o.supervisorId
        ? "no supervisor named"
        : !s
          ? "supervisor not on record"
          : s.id === o.learnerId
            ? "learner cannot supervise themselves"
            : day < s.activeFrom || (s.activeTo && day > s.activeTo)
              ? "supervisor was not in post on that date"
              : (s.yearsExperience ?? 0) < minYears
                ? `supervisor has under ${minYears} years of experience`
                : o.employer && s.employer !== o.employer
                  ? "supervisor works for a different employer"
                  : null;
      if (reason) unc.push({ id: o.id, reason });
      else {
        covered.push(o.id);
        load[s!.id] = (load[s!.id] ?? 0) + 1;
      }
    }
    return { covered, uncovered: unc, supervisorLoad: load };
  },
);
