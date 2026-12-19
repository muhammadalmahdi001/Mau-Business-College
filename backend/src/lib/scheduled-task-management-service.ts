// A39 ADM027 — scheduled-task management. Lists every scheduled task that has run (from the job-run log) with its last result, run count and health (healthy, stale, failing, never ran, paused), and lets an administrator pause or resume a task with a note. taskEnabled(name) is checked by job-runner before each run, so a paused task is skipped (and logged as skipped) until resumed.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { taskHealth, taskNameProblem } from "./a39-adm-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export async function taskEnabled(name: string): Promise<boolean> {
  try {
    const c = await prisma.scheduledTaskControl.findUnique({ where: { name } });
    return c ? c.enabled : true;
  } catch {
    return true;
  }
}
export async function list(actor: { role: string }, maxAgeHours = 36, now = new Date()) {
  if (![...ADMINS, "AUDITOR", "QA_OFFICER"].includes(actor.role)) return fail(403, "Not allowed.");
  const [groups, controls] = await Promise.all([
    prisma.scheduledJobRun.groupBy({
      by: ["job"],
      _count: { _all: true },
      _max: { startedAt: true },
    }),
    prisma.scheduledTaskControl.findMany({ take: 200 }),
  ]);
  const ctl = new Map(controls.map((c) => [c.name, c]));
  const names = [...new Set([...groups.map((g) => g.job), ...controls.map((c) => c.name)])].sort();
  return Promise.all(
    names.map(async (name) => {
      const g = groups.find((x) => x.job === name),
        last = g?._max.startedAt
          ? await prisma.scheduledJobRun.findFirst({
              where: { job: name },
              orderBy: { startedAt: "desc" },
            })
          : null,
        c = ctl.get(name);
      return {
        name,
        runs: g?._count._all ?? 0,
        lastRunAt: last?.startedAt ?? null,
        lastOk: last ? last.ok : null,
        lastError: last?.error ?? null,
        paused: c ? !c.enabled : false,
        note: c?.note ?? null,
        health: taskHealth(
          {
            lastRunAt: last?.startedAt ?? null,
            lastOk: last && last.finishedAt ? last.ok : null,
            paused: c ? !c.enabled : false,
          },
          now,
          maxAgeHours,
        ),
      };
    }),
  );
}
export async function setEnabled(
  actor: { id: string; role: string },
  name: string,
  enabled: boolean,
  note?: string,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = taskNameProblem(name);
  if (bad) return fail(400, bad);
  if (!enabled && (note ?? "").trim().length < 5)
    return fail(400, "Say why the task is being paused.");
  const row = await prisma.scheduledTaskControl.upsert({
    where: { name },
    create: { name, enabled, note: note?.trim() ?? null, updatedById: actor.id },
    update: { enabled, note: note?.trim() ?? null, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(
    actor.id,
    enabled ? "SCHEDULED_TASK_RESUMED" : "SCHEDULED_TASK_PAUSED",
    "ScheduledTaskControl",
    name,
    { note },
  );
  return row;
}
export async function runs(actor: { role: string }, name: string, take = 30) {
  if (![...ADMINS, "AUDITOR", "QA_OFFICER"].includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.scheduledJobRun.findMany({
    where: { job: name },
    orderBy: { startedAt: "desc" },
    take: Math.min(take, 100),
  });
}
