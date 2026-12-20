import { defineService } from "../../core/service";
import { Problems, words } from "../../core/validate";
export default defineService<
  {
    supervisor: { id: string; authorisedFrom: string; authorisedTo?: string };
    placement: { start: string; end: string };
    confirmation: {
      confirmedOn: string;
      tasks: string[];
      hoursSupervised: number;
      statement: string;
      learnerPresentAndPerformed: boolean;
    };
  },
  { accepted: boolean; problems: string[] }
>(
  {
    code: "POE-QUAL-015",
    name: "Support employer or supervisor confirmation",
    roles: ["attachment_supervisor", "employer_rep"],
  },
  ({ supervisor: s, placement, confirmation: c }, ctx) => {
    const p = new Problems();
    p.check(ctx.actor.id === s.id, "confirmation must come from the supervisor");
    p.check(c.confirmedOn >= placement.start, "confirmed before placement started");
    p.check(
      c.confirmedOn >= s.authorisedFrom && (!s.authorisedTo || c.confirmedOn <= s.authorisedTo),
      "supervisor not authorised on that date",
    );
    p.check(c.tasks.length > 0, "tasks required");
    p.check(c.hoursSupervised > 0, "supervised hours required");
    p.check(words(c.statement) >= 25, "statement needs at least 25 words");
    p.check(
      c.learnerPresentAndPerformed,
      "supervisor must confirm the learner personally performed the tasks",
    );
    return { accepted: p.ok, problems: p.list };
  },
);
