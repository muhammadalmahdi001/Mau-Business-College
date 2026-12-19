// A40 APL020 — appeal workflow configuration. The stages of an appeal and the days allowed at each (filed → assigned → under review → decided by default) are a versioned setting: administrators publish a new version, it becomes active, older versions stay readable. Case due dates and the overdue count in the appeals report come from the active version.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { DEFAULT_STAGES, stagesProblem, totalSlaDays, type Stage } from "./a40-apl-rules.js";
const ADMINS = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"],
  READ = [...ADMINS, "EXAMINATION_OFFICER", "QA_OFFICER", "AUDITOR"];
type Actor = { id: string; role: string };
export async function activeStages(): Promise<Stage[]> {
  const v = await prisma.appealWorkflowVersion.findFirst({
    where: { active: true },
    orderBy: { version: "desc" },
  });
  return v ? (v.stages as unknown as Stage[]) : DEFAULT_STAGES;
}
export async function active(actor: { role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const v = await prisma.appealWorkflowVersion.findFirst({
    where: { active: true },
    orderBy: { version: "desc" },
  });
  const stages = v ? (v.stages as unknown as Stage[]) : DEFAULT_STAGES;
  return {
    version: v?.version ?? 0,
    builtIn: !v,
    stages,
    totalDays: totalSlaDays(stages),
    note: v?.note ?? "Built-in default",
  };
}
export async function publish(actor: Actor, stages: Stage[], note: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = stagesProblem(stages);
  if (bad) return fail(400, bad);
  if (note.trim().length < 5) return fail(400, "Say what changed and why.");
  const last = await prisma.appealWorkflowVersion.findFirst({ orderBy: { version: "desc" } });
  const row = await prisma.$transaction(async (tx) => {
    await tx.appealWorkflowVersion.updateMany({ where: { active: true }, data: { active: false } });
    return tx.appealWorkflowVersion.create({
      data: {
        version: (last?.version ?? 0) + 1,
        stages: stages as never,
        note: note.trim(),
        active: true,
        createdById: actor.id,
      },
    });
  });
  await audit(actor.id, "APPEAL_WORKFLOW_PUBLISHED", "AppealWorkflowVersion", row.id, {
    version: row.version,
  });
  return row;
}
export async function rollback(actor: Actor, version: number) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const v = await prisma.appealWorkflowVersion.findUnique({ where: { version } });
  if (!v) return fail(404, "Version not found.");
  await prisma.$transaction([
    prisma.appealWorkflowVersion.updateMany({ where: { active: true }, data: { active: false } }),
    prisma.appealWorkflowVersion.update({ where: { version }, data: { active: true } }),
  ]);
  await audit(actor.id, "APPEAL_WORKFLOW_ROLLBACK", "AppealWorkflowVersion", v.id, { version });
  return { active: version };
}
export const history = (actor: { role: string }) =>
  READ.includes(actor.role)
    ? prisma.appealWorkflowVersion.findMany({ orderBy: { version: "desc" }, take: 30 })
    : fail(403, "Not allowed.");
