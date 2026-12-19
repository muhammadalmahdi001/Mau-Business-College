// A35 FDB018 — feedback-to-action tracking: an improvement action (FDB017) is linked to the survey finding that caused it, with an owner, a due date and a status; the loop summary shows how many findings have actions and how many are overdue, and an hourly sweep nudges owners of overdue actions.
import { prisma } from "./prisma.js";
import { questionsOf, summaryOf, surveyOf, type Actor } from "./survey-core.js";
import {
  actionLinkProblem,
  actionOverdue,
  findingsFromSummary,
  loopSummary,
} from "./a35-fdb-rules.js";
import { audit, fail, notify } from "./a35-kit.js";

const ROLES = [
  "QA_OFFICER",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
];
export async function suggestedFindings(surveyId: string, actor: Actor) {
  const s = await summaryOf(surveyId, actor);
  if (s.visibility === "none") return { findings: [], note: s.note };
  return {
    findings: findingsFromSummary(
      (
        s.questions as {
          prompt: string;
          type: string;
          average?: number | null;
          score?: number | null;
          favourablePct?: number | null;
          n: number;
        }[]
      ).filter((q) => !("suppressed" in q)),
    ),
    note: null,
  };
}
export async function createActionFromFinding(
  surveyId: string,
  input: {
    questionId?: string | null;
    finding: string;
    title: string;
    ownerUserId: string;
    dueDate?: Date | null;
    courseId?: string | null;
  },
  actor: Actor,
) {
  if (!ROLES.includes(actor.role)) fail(403, "You can't create improvement actions.");
  const s = await surveyOf(surveyId);
  const bad = actionLinkProblem({
    finding: input.finding,
    dueDate: input.dueDate ?? null,
    now: new Date(),
    ownerUserId: input.ownerUserId,
  });
  if (bad) fail(400, bad);
  if (input.questionId && !(await questionsOf(surveyId)).some((q) => q.id === input.questionId))
    fail(400, "That question is not in this survey.");
  const courseId = input.courseId ?? s.courseId;
  if (!courseId) fail(400, "Say which course this action is for.");
  const owner = await prisma.user.findUnique({
    where: { id: input.ownerUserId },
    select: { id: true, isActive: true },
  });
  if (!owner?.isActive) fail(404, "That owner account was not found or is inactive.");
  const action = await prisma.courseImprovementAction.create({
    data: {
      courseId: courseId!,
      title: input.title.trim().slice(0, 300),
      detail: input.finding.trim(),
      source: `Survey: ${s.title}`,
      ownerName: null,
      dueDate: input.dueDate ?? null,
      createdById: actor.id,
    },
  });
  const link = await prisma.feedbackActionLink.create({
    data: {
      actionId: action.id,
      surveyId,
      questionId: input.questionId ?? null,
      finding: input.finding.trim(),
      ownerUserId: input.ownerUserId,
      createdById: actor.id,
    },
  });
  await notify(
    input.ownerUserId,
    "You own an improvement action",
    `${input.title}${input.dueDate ? ` — due ${input.dueDate.toISOString().slice(0, 10)}` : ""}`,
  );
  await audit(actor.id, "FEEDBACK_ACTION_CREATED", "CourseImprovementAction", action.id, {
    surveyId,
    questionId: input.questionId ?? null,
  });
  return { action, link };
}
export async function actionsForSurvey(surveyId: string, actor: Actor) {
  if (![...ROLES, "AUDITOR"].includes(actor.role)) fail(403, "You can't see improvement actions.");
  const links = await prisma.feedbackActionLink.findMany({ where: { surveyId }, take: 500 });
  const actions = await prisma.courseImprovementAction.findMany({
    where: { id: { in: links.map((l) => l.actionId) } },
  });
  const byId = new Map(actions.map((a) => [a.id, a]));
  const summary = await suggestedFindings(surveyId, actor).catch(() => ({
    findings: [] as string[],
  }));
  const rows = links.map((l) => ({
    ...l,
    action: byId.get(l.actionId) ?? null,
    overdue: byId.get(l.actionId) ? actionOverdue(byId.get(l.actionId)!, new Date()) : false,
  }));
  return {
    loop: loopSummary(Math.max(summary.findings.length, links.length), actions, new Date()),
    actions: rows,
  };
}
export async function sweepOverdueActions(now = new Date()) {
  const links = await prisma.feedbackActionLink.findMany({
    where: { overdueNotifiedAt: null },
    take: 1000,
  });
  if (!links.length) return { examined: 0, notified: 0 };
  const acts = await prisma.courseImprovementAction.findMany({
    where: { id: { in: links.map((l) => l.actionId) } },
  });
  const byId = new Map(acts.map((a) => [a.id, a]));
  let notified = 0;
  for (const l of links) {
    const a = byId.get(l.actionId);
    if (!a || !actionOverdue(a, now)) continue;
    if (l.ownerUserId) await notify(l.ownerUserId, "Improvement action overdue", a.title);
    await notify(l.createdById, "An improvement action is overdue", a.title);
    await prisma.feedbackActionLink.update({
      where: { id: l.id },
      data: { overdueNotifiedAt: now },
    });
    notified++;
  }
  return { examined: links.length, notified };
}
let timer: NodeJS.Timeout | null = null;
export function startActionSweep(): boolean {
  if (timer || process.env.FEEDBACK_ACTION_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepOverdueActions().catch((e) => console.error("[feedback-actions]", e)),
    6 * 3_600_000,
  );
  timer.unref?.();
  return true;
}
export function stopActionSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
