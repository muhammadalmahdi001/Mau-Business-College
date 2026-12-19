// A35 FDB011 — survey scheduling: open and close dates, publish/close now, and an hourly sweep that announces a survey to its audience the moment it opens and stamps it closed (pattern: review-deadline-service).
import { prisma } from "./prisma.js";
import { mustManage, surveyOf, questionsOf, type Actor } from "./survey-core.js";
import { scheduleProblem, sweepAction } from "./a35-fdb-rules.js";
import { audit, fail, notify } from "./a35-kit.js";
import { resolveAudience } from "./notification-admin-service.js";

export async function scheduleSurvey(
  surveyId: string,
  opensAt: Date | null,
  closesAt: Date | null,
  actor: Actor,
) {
  const s = await surveyOf(surveyId);
  mustManage(s, actor);
  if (s.status === "closed") fail(409, "A closed survey can't be rescheduled; clone it instead.");
  if ((await prisma.surveyQuestion.count({ where: { surveyId } })) < 1)
    fail(409, "Add questions before scheduling.");
  const now = new Date();
  const bad = scheduleProblem(opensAt, closesAt, now);
  if (bad) fail(400, bad);
  const status = opensAt && opensAt.getTime() > now.getTime() ? "scheduled" : "open";
  const row = await prisma.survey.update({
    where: { id: s.id },
    data: { opensAt, closesAt, status, closedNotifiedAt: null, updatedAt: now },
  });
  await audit(actor.id, "SURVEY_SCHEDULED", "Survey", s.id, { opensAt, closesAt });
  if (status === "open") await announce(row.id);
  return row;
}
export async function publishNow(surveyId: string, actor: Actor) {
  const s = await surveyOf(surveyId);
  return scheduleSurvey(
    surveyId,
    new Date(),
    s.closesAt && s.closesAt.getTime() > Date.now()
      ? s.closesAt
      : new Date(Date.now() + 14 * 86_400_000),
    actor,
  );
}
export async function closeNow(surveyId: string, actor: Actor) {
  const s = await surveyOf(surveyId);
  mustManage(s, actor);
  if (s.status === "closed") return s;
  const row = await prisma.survey.update({
    where: { id: s.id },
    data: {
      status: "closed",
      closesAt: new Date(),
      closedNotifiedAt: new Date(),
      updatedAt: new Date(),
    },
  });
  await audit(actor.id, "SURVEY_CLOSED", "Survey", s.id);
  return row;
}
async function announce(surveyId: string) {
  const s = await surveyOf(surveyId);
  if (!s.audience) return 0;
  const { userIds } = await resolveAudience(s.audience as never);
  await questionsOf(s.id);
  for (const u of userIds)
    await notify(
      u,
      `New survey: ${s.title}`,
      s.closesAt
        ? `Please answer before ${s.closesAt.toISOString().slice(0, 10)}.`
        : "Please share your views.",
    );
  return userIds.length;
}
export async function sweepSurveys(now = new Date()) {
  const rows = await prisma.survey.findMany({
    where: { isTemplate: false, status: { in: ["scheduled", "open"] } },
    take: 1000,
  });
  let opened = 0,
    closed = 0,
    told = 0;
  for (const s of rows) {
    const a = sweepAction(s, now);
    if (a === "announce_open") {
      await prisma.survey.update({ where: { id: s.id }, data: { status: "open" } });
      told += await announce(s.id);
      opened++;
    } else if (a === "close") {
      await prisma.survey.update({
        where: { id: s.id },
        data: { status: "closed", closedNotifiedAt: now },
      });
      if (s.createdById)
        await notify(
          s.createdById,
          `Survey closed: ${s.title}`,
          `${await prisma.surveyResponse.count({ where: { surveyId: s.id } })} responses were received.`,
        );
      closed++;
    }
  }
  return { examined: rows.length, opened, closed, notified: told };
}
let timer: NodeJS.Timeout | null = null;
export function startSurveySweep(): boolean {
  if (timer || process.env.SURVEY_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepSurveys().catch((e) => console.error("[survey-sweep]", e)),
    3_600_000,
  );
  timer.unref?.();
  return true;
}
export function stopSurveySweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
