import { defineService, ensure } from "../../core/service";

export interface ContributionStatement {
  employerRepId: string;
  employerId: string;
  learnerId: string;
  roleDescription: string;
  periodFrom: string;
  periodTo: string;
  tasksPerformed: string[];
  supervisionLevel: "direct" | "indirect" | "independent";
  individualWork: boolean;
  teamSize?: number;
  signedOn?: string;
}
export interface ContributionOutput {
  valid: boolean;
  problems: string[];
  consistentWithPlacement: boolean;
  teamWorkNeedsIndividualStatement: boolean;
}

/** Checks an employer's confirmation of what the learner personally did: period inside the placement, tasks named, supervision level stated, signed, and team work separated out. */
export default defineService<
  {
    statement: ContributionStatement;
    placement: { learnerId: string; employerId: string; start: string; end: string };
  },
  ContributionOutput
>(
  {
    code: "POE-WORK-010",
    name: "Support employer confirmation of learner contribution",
    roles: ["employer_rep", "attachment_supervisor", "internal_assessor"],
  },
  ({ statement: s, placement }, ctx) => {
    ensure(
      ctx.actor.id === s.employerRepId,
      "the statement must be given by the employer representative named on it",
    );
    const problems: string[] = [];
    const consistent =
      s.learnerId === placement.learnerId &&
      s.employerId === placement.employerId &&
      Date.parse(s.periodFrom) >= Date.parse(placement.start) &&
      Date.parse(s.periodTo) <= Date.parse(placement.end) + 86399999;
    if (s.learnerId !== placement.learnerId)
      problems.push("the statement is about a different learner");
    if (s.employerId !== placement.employerId)
      problems.push("the statement comes from a different employer than the placement");
    if (
      Date.parse(s.periodFrom) < Date.parse(placement.start) ||
      Date.parse(s.periodTo) > Date.parse(placement.end) + 86399999
    )
      problems.push("the stated period falls outside the placement");
    if (Date.parse(s.periodTo) < Date.parse(s.periodFrom))
      problems.push("the period ends before it starts");
    if (s.roleDescription.trim().length < 20)
      problems.push("describe the learner's role (20+ characters)");
    if (s.tasksPerformed.length === 0) problems.push("list the tasks the learner performed");
    if (!s.signedOn) problems.push("the statement is not signed");
    const team = (s.teamSize ?? 1) > 1;
    if (team && s.individualWork)
      problems.push("a team task cannot be confirmed as individual work");
    return {
      valid: problems.length === 0,
      problems,
      consistentWithPlacement: consistent,
      teamWorkNeedsIndividualStatement: team && !s.individualWork,
    };
  },
);
