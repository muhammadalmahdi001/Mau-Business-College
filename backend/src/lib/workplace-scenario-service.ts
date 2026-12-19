// A33 CBA004 — workplace scenario assessments: author a scenario (tasks, safety notes), publish it, book candidates with an authorised assessor, record task-by-task observations and the outcome.
import { prisma } from "./prisma.js";
import { scenarioOutcomeProblem, scenarioProblem, scenarioRunProblem } from "./a33-cba-rules.js";
import { audit, fail, notify, userIdOfStudent } from "./a33-kit.js";
import { isAuthorised } from "./assessor-authorization-service.js";

export async function createScenario(
  input: {
    competencyId: string;
    title: string;
    context: string;
    tasks: { text: string }[];
    safetyNotes?: string | null;
    workplaceType: string;
  },
  actorId: string,
) {
  const bad = scenarioProblem(input);
  if (bad) fail(400, bad);
  if (
    !(await prisma.competency.findUnique({
      where: { id: input.competencyId },
      select: { id: true },
    }))
  )
    fail(404, "Competency not found.");
  const row = await prisma.workplaceScenario.create({
    data: {
      competencyId: input.competencyId,
      title: input.title.trim(),
      context: input.context.trim(),
      tasks: input.tasks as unknown as object,
      safetyNotes: input.safetyNotes?.trim() || null,
      workplaceType: input.workplaceType,
      createdById: actorId,
    },
  });
  await audit(actorId, "SCENARIO_CREATED", "WorkplaceScenario", row.id);
  return row;
}
export async function publishScenario(id: string, actorId: string) {
  const s = await prisma.workplaceScenario.findUnique({ where: { id } });
  if (!s) return fail(404, "Scenario not found.");
  if (s.status === "published") fail(409, "Already published.");
  await audit(actorId, "SCENARIO_PUBLISHED", "WorkplaceScenario", id);
  return prisma.workplaceScenario.update({ where: { id }, data: { status: "published" } });
}
export async function bookScenario(
  input: { scenarioId: string; studentId: string; assessorId: string; scheduledFor: Date },
  actorId: string,
) {
  const s = await prisma.workplaceScenario.findUnique({ where: { id: input.scenarioId } });
  if (!s) return fail(404, "Scenario not found.");
  const bad = scenarioRunProblem(
    {
      scenarioStatus: s.status,
      scheduledFor: input.scheduledFor,
      assessorAuthorised:
        (await isAuthorised(input.assessorId, s.competencyId)) ||
        !(await prisma.assessorAuthorization.count({ where: { competencyId: s.competencyId } })),
      alreadyBooked: !!(await prisma.workplaceScenarioRun.findFirst({
        where: { scenarioId: s.id, studentId: input.studentId, status: "booked" },
        select: { id: true },
      })),
    },
    new Date(),
  );
  if (bad) fail(409, bad);
  const row = await prisma.workplaceScenarioRun.create({ data: input });
  const uid = await userIdOfStudent(input.studentId);
  if (uid)
    await notify(
      uid,
      `Workplace assessment: ${s.title}`,
      `Booked for ${input.scheduledFor.toISOString().slice(0, 16).replace("T", " ")}.`,
    );
  await notify(input.assessorId, "Workplace assessment booked", s.title);
  await audit(actorId, "SCENARIO_BOOKED", "WorkplaceScenarioRun", row.id);
  return row;
}
export async function completeScenarioRun(
  runId: string,
  input: { observations: { task: number; met: boolean; note?: string }[]; outcome: string },
  actor: { id: string; role: string },
) {
  const r = await prisma.workplaceScenarioRun.findUnique({ where: { id: runId } });
  if (!r) return fail(404, "Booking not found.");
  if (r.assessorId !== actor.id && !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role))
    fail(403, "Only the booked assessor can record this.");
  const s = await prisma.workplaceScenario.findUnique({ where: { id: r.scenarioId } });
  const bad = scenarioOutcomeProblem({
    status: r.status,
    observations: input.observations,
    taskCount: (s!.tasks as unknown[]).length,
    outcome: input.outcome,
  });
  if (bad) fail(400, bad);
  await audit(actor.id, "SCENARIO_COMPLETED", "WorkplaceScenarioRun", runId, {
    outcome: input.outcome,
  });
  return prisma.workplaceScenarioRun.update({
    where: { id: runId },
    data: {
      observations: input.observations as unknown as object,
      outcome: input.outcome,
      status: "completed",
      completedAt: new Date(),
    },
  });
}
export const listScenarios = (competencyId?: string) =>
  prisma.workplaceScenario.findMany({
    where: competencyId ? { competencyId } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
export const myScenarioRuns = (assessorId: string) =>
  prisma.workplaceScenarioRun.findMany({
    where: { assessorId, status: "booked" },
    orderBy: { scheduledFor: "asc" },
    take: 100,
  });
