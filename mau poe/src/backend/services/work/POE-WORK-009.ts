import { defineService, ensure } from "../../core/service";

export interface FeedbackArea {
  area: string;
  rating: 1 | 2 | 3 | 4 | 5;
  comment?: string;
}
export interface SupervisorFeedbackOutput {
  valid: boolean;
  problems: string[];
  averageRating: number;
  weakAreas: string[];
  strongAreas: string[];
  weight: "corroborating";
}

/** Structured supervisor feedback: every rating of 2 or below needs a comment, areas must be unique and the overall comment substantive; it carries corroborating weight only. */
export default defineService<
  {
    supervisorId: string;
    areas: FeedbackArea[];
    overallComment: string;
    periodFrom: string;
    periodTo: string;
    requiredAreas: string[];
  },
  SupervisorFeedbackOutput
>(
  {
    code: "POE-WORK-009",
    name: "Support supervisor feedback",
    roles: ["attachment_supervisor", "employer_rep"],
  },
  ({ supervisorId, areas, overallComment, periodFrom, periodTo, requiredAreas }, ctx) => {
    ensure(ctx.actor.id === supervisorId, "feedback is given by the supervisor named on it");
    const problems: string[] = [];
    if (Date.parse(periodTo) < Date.parse(periodFrom))
      problems.push("the period ends before it starts");
    const seen = new Set<string>();
    for (const a of areas) {
      if (seen.has(a.area)) problems.push(`${a.area}: rated twice`);
      seen.add(a.area);
      if (!Number.isInteger(a.rating) || a.rating < 1 || a.rating > 5)
        problems.push(`${a.area}: rating must be 1 to 5`);
      else if (a.rating <= 2 && (a.comment ?? "").trim().length < 15)
        problems.push(
          `${a.area}: a rating of ${a.rating} needs a comment of at least 15 characters`,
        );
    }
    requiredAreas.filter((r) => !seen.has(r)).forEach((r) => problems.push(`${r}: not rated`));
    if (overallComment.trim().length < 30)
      problems.push("the overall comment needs at least 30 characters");
    const avg = areas.length
      ? Math.round((areas.reduce((a, x) => a + x.rating, 0) / areas.length) * 100) / 100
      : 0;
    return {
      valid: problems.length === 0,
      problems,
      averageRating: avg,
      weakAreas: areas.filter((a) => a.rating <= 2).map((a) => a.area),
      strongAreas: areas.filter((a) => a.rating >= 4).map((a) => a.area),
      weight: "corroborating",
    };
  },
);
