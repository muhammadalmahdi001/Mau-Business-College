// A35 FDB005 — student satisfaction surveys: an institution-wide survey addressed to an audience (roles, a course, named people — the same audience rules as broadcasts). Learners see the surveys addressed to them that are open and not yet answered.
import { prisma } from "./prisma.js";
import { createSurvey, hasAnswered, isInAudience, type Actor } from "./survey-core.js";
import {
  DEFAULT_FORMS,
  INSTITUTION_SURVEY_ROLES,
  scheduleProblem,
  surveyState,
  type QDef,
} from "./a35-fdb-rules.js";
import { audienceProblem } from "./notification-audience-rules.js";
import { audit, fail } from "./a35-kit.js";

export async function createSatisfactionSurvey(
  actor: Actor,
  i: {
    title?: string;
    description?: string;
    questions?: QDef[];
    audience: Record<string, unknown>;
    opensAt?: Date | null;
    closesAt?: Date | null;
    anonymous?: boolean;
    minResponses?: number;
    reminderEveryDays?: number;
  },
) {
  if (!(INSTITUTION_SURVEY_ROLES as readonly string[]).includes(actor.role))
    fail(
      403,
      "Only the quality office, registrar or principal can run an institution-wide survey.",
    );
  const bad = audienceProblem(i.audience as never);
  if (bad) fail(400, bad);
  if (i.opensAt || i.closesAt) {
    const p = scheduleProblem(i.opensAt ?? null, i.closesAt ?? null, new Date());
    if (p) fail(400, p);
  }
  const def = DEFAULT_FORMS.satisfaction;
  const s = await createSurvey(
    {
      kind: "satisfaction",
      title: i.title ?? def.title,
      description: i.description,
      questions: i.questions?.length ? i.questions : def.questions,
      audience: i.audience,
      anonymous: i.anonymous ?? true,
      minResponses: i.minResponses ?? 10,
      opensAt: i.opensAt ?? null,
      closesAt: i.closesAt ?? null,
      status: i.opensAt && i.opensAt.getTime() > Date.now() ? "scheduled" : "open",
      confidentiality: "comments_to_qa",
    },
    actor.id,
  );
  if (i.reminderEveryDays)
    await prisma.survey.update({
      where: { id: s.id },
      data: { reminderEveryDays: i.reminderEveryDays },
    });
  await audit(actor.id, "SATISFACTION_SURVEY_CREATED", "Survey", s.id, { audience: i.audience });
  return s;
}
/** What a learner (or any user) can answer right now. */
export async function surveysForMe(userId: string, now = new Date()) {
  const open = await prisma.survey.findMany({
    where: { kind: "satisfaction", isTemplate: false, status: { in: ["open", "scheduled"] } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const out = [];
  for (const s of open) {
    if (surveyState(s, now) !== "open") continue;
    if (!(await isInAudience(s, userId))) continue;
    out.push({
      id: s.id,
      title: s.title,
      description: s.description,
      closesAt: s.closesAt,
      anonymous: s.anonymous,
      answered: await hasAnswered(s, userId),
    });
  }
  return {
    pending: out.filter((x) => !x.answered),
    answered: out.filter((x) => x.answered).length,
  };
}
