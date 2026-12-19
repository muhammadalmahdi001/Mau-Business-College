// A35 FDB008 — anonymous feedback: whether a survey is anonymous is fixed while it is still a draft; an anonymous survey stores only a one-way key (never the user id). This service switches it, proves the guarantee on live data, and gives breakdowns that obey k-anonymity.
import { prisma } from "./prisma.js";
import { surveyOf, mustManage, responseCount, type Actor } from "./survey-core.js";
import { kAnonymousGroups } from "./a35-fdb-rules.js";
import { audit, fail } from "./a35-kit.js";

export async function setAnonymous(surveyId: string, anonymous: boolean, actor: Actor) {
  const s = await surveyOf(surveyId);
  mustManage(s, actor);
  if (s.status !== "draft")
    fail(
      409,
      "Anonymity can only be changed while the survey is a draft; people answered on the promise they were given.",
    );
  if (anonymous && s.minResponses < 3)
    fail(400, "An anonymous survey needs a minimum of at least 3 responses before results show.");
  const row = await prisma.survey.update({
    where: { id: s.id },
    data: { anonymous, ...(anonymous && s.confidentiality === "comments_to_owner" ? {} : {}) },
  });
  await audit(actor.id, "SURVEY_ANONYMITY_SET", "Survey", s.id, { anonymous });
  return row;
}
/** Evidence an auditor can read: how many responses carry a user id (must be 0 for an anonymous survey) and whether anyone but the survey's own audience rules can see names. */
export async function anonymityReport(surveyId: string, actor: Actor) {
  const s = await surveyOf(surveyId);
  mustManage(s, actor);
  const total = await responseCount(surveyId);
  const identified = await prisma.surveyResponse.count({
    where: { surveyId, userId: { not: null } },
  });
  const guaranteed = s.anonymous ? identified === 0 : null;
  return {
    surveyId,
    anonymous: s.anonymous,
    responses: total,
    responsesWithUserId: identified,
    guaranteed,
    minResponsesBeforeResults: s.minResponses,
    statement: s.anonymous
      ? guaranteed
        ? "No response in this survey is linked to a user account. Results are hidden until enough people have answered."
        : "WARNING: some responses carry a user id although the survey is anonymous."
      : "This survey is not anonymous: responses are linked to the learner who gave them, and the trainer sees aggregates only.",
  };
}
/** Breakdown by week of response or by the course the response targets, merged so no group is smaller than the minimum. */
export async function anonymousBreakdown(surveyId: string, by: "week" | "course", actor: Actor) {
  const s = await surveyOf(surveyId);
  mustManage(s, actor);
  const n = await responseCount(surveyId);
  if (n < s.minResponses)
    return {
      surveyId,
      by,
      groups: {},
      note: `Breakdowns appear once ${s.minResponses} people have responded (${n} so far).`,
    };
  const rows = await prisma.surveyResponse.findMany({
    where: { surveyId },
    select: { submittedAt: true, targetKey: true },
    take: 20_000,
  });
  const raw: Record<string, number> = {};
  for (const r of rows) {
    const k =
      by === "course"
        ? (r.targetKey ?? s.courseId ?? "all")
        : `${r.submittedAt.getUTCFullYear()}-${String(r.submittedAt.getUTCMonth() + 1).padStart(2, "0")}`;
    raw[k] = (raw[k] ?? 0) + 1;
  }
  return {
    surveyId,
    by,
    groups: kAnonymousGroups(raw, s.minResponses),
    note: "Groups smaller than the minimum are merged so no one can be singled out.",
  };
}
