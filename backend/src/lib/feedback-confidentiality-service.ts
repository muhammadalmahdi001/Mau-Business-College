// A35 FDB015 — feedback confidentiality: who may see raw comments versus aggregates, for surveys (per-survey level) and for course evaluations (extends getEvaluationSetting with a comment-access rule). Raw comments never show below the minimum number of responses.
import { prisma } from "./prisma.js";
import { mustManage, surveyOf, responseCount, type Actor } from "./survey-core.js";
import {
  CONFIDENTIALITY_LEVELS,
  CONFIDENTIALITY_RULES,
  resultVisibility,
} from "./a35-fdb-rules.js";
import { getEvaluationSetting } from "./course-evaluation-db.js";
import { audit, fail } from "./a35-kit.js";
import { canTeachCourse } from "./course-access.js";

export const confidentialityGuide = () => ({
  levels: CONFIDENTIALITY_LEVELS.map((l) => ({ level: l, rule: CONFIDENTIALITY_RULES[l] })),
});
export async function setConfidentiality(surveyId: string, level: string, actor: Actor) {
  if (!(CONFIDENTIALITY_LEVELS as readonly string[]).includes(level))
    fail(400, `Level must be one of: ${CONFIDENTIALITY_LEVELS.join(", ")}.`);
  const s = await surveyOf(surveyId);
  mustManage(s, actor);
  const rank = (l: string) => CONFIDENTIALITY_LEVELS.indexOf(l as never);
  const n = await responseCount(surveyId);
  // Once people have answered under a promise, it can only be tightened, never loosened.
  if (n > 0 && s.status !== "draft" && rank(level) < rank(s.confidentiality))
    fail(
      409,
      "People have already answered under the current promise; confidentiality can be tightened but not loosened.",
    );
  const row = await prisma.survey.update({ where: { id: s.id }, data: { confidentiality: level } });
  await audit(actor.id, "SURVEY_CONFIDENTIALITY_SET", "Survey", s.id, {
    from: s.confidentiality,
    to: level,
  });
  return row;
}
export async function whoCanSee(surveyId: string, actor: Actor) {
  const s = await surveyOf(surveyId);
  const n = await responseCount(surveyId);
  const roles = ["TRAINER", "QA_OFFICER", "DEPARTMENT_HEAD", "REGISTRAR", "STUDENT"].map(
    (role) => ({
      role,
      ...resultVisibility({
        role,
        isOwner: false,
        level: s.confidentiality,
        n,
        min: s.minResponses,
      }),
    }),
  );
  return {
    surveyId,
    level: s.confidentiality,
    rule: CONFIDENTIALITY_RULES[s.confidentiality],
    owner: resultVisibility({
      role: "TRAINER",
      isOwner: s.createdById === actor.id,
      level: s.confidentiality,
      n,
      min: s.minResponses,
    }),
    roles,
  };
}
/** Course evaluations: comments of CourseFeedback are readable by quality staff and the course's trainers only once enough learners responded. */
export async function courseCommentAccess(
  courseId: string,
  actor: Actor,
): Promise<{ mayReadComments: boolean; reason: string | null }> {
  const setting = await getEvaluationSetting(courseId);
  const n = await prisma.courseFeedback.count({ where: { courseId } });
  const qa = [
    "QA_OFFICER",
    "AUDITOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "SUPER_ADMIN",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
  ].includes(actor.role);
  if (n < setting.minResponses)
    return {
      mayReadComments: false,
      reason: `Comments appear once ${setting.minResponses} learners have responded (${n} so far).`,
    };
  if (qa || (await canTeachCourse(actor, courseId))) return { mayReadComments: true, reason: null };
  return {
    mayReadComments: false,
    reason: "Only the course's trainers and quality staff read comments.",
  };
}
