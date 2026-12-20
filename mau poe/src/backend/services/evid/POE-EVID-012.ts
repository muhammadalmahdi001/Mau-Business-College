import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
/** Supervisors report what they observed; they cannot rate competence. Authorisation must be valid on the observation date. */
export default defineService<
  {
    supervisor: { id: string; authorisedFrom: string; authorisedTo?: string; employerId: string };
    employerId: string;
    observedOn: string;
    tasks: string[];
    hours: number;
    comment: string;
    ratesCompetence?: boolean;
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-EVID-012",
    name: "Capture workplace supervisor observations",
    roles: ["attachment_supervisor", "employer_rep"],
  },
  ({ supervisor: s, employerId, observedOn, tasks, hours, comment, ratesCompetence }, ctx) => {
    const p = new Problems();
    p.check(ctx.actor.id === s.id, "must be recorded by the supervisor");
    p.check(s.employerId === employerId, "supervisor does not belong to this employer");
    p.check(
      observedOn >= s.authorisedFrom && (!s.authorisedTo || observedOn <= s.authorisedTo),
      "supervisor authorisation not valid on that date",
    );
    p.check(tasks.length > 0, "list tasks observed");
    p.check(hours > 0 && hours <= 12, "hours must be 0-12");
    p.check(comment.trim().length >= 30, "comment too short");
    p.check(!ratesCompetence, "supervisors may not rate competence");
    return { valid: p.ok, problems: p.list };
  },
);
