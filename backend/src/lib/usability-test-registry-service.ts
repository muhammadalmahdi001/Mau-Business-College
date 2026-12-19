// A40 UX025 — user-interface usability testing. Staff plan a moderated session with a participant of a given role, record each task (completed, seconds, errors, note), close it, and read the results: completion rate, median time, errors per task and a verdict (usable ≥ 80%, needs work ≥ 50%, failing below).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { SESSION_FLOW, sessionProblem, usabilityMetrics } from "./a40-ux-rules.js";
const STAFF = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "PROGRAMME_COORDINATOR"];
type Actor = { id: string; role: string };
const gate = (a: Actor) => (STAFF.includes(a.role) ? true : fail(403, "Not allowed."));
export async function plan(
  actor: Actor,
  o: { title: string; participantRole: string; scheduledAt: Date; tasks: string[] },
) {
  gate(actor);
  const bad = sessionProblem(o);
  if (bad) return fail(400, bad);
  if (!o.tasks.length || o.tasks.length > 15 || o.tasks.some((t) => t.trim().length < 5))
    return fail(400, "Give 1 to 15 tasks of at least 5 characters.");
  const s = await prisma.usabilitySession.create({
    data: {
      title: o.title.trim(),
      participantRole: o.participantRole.trim(),
      facilitatorId: actor.id,
      scheduledAt: o.scheduledAt,
    },
  });
  await prisma.usabilityTask.createMany({
    data: o.tasks.map((t) => ({ sessionId: s.id, task: t.trim() })),
  });
  await audit(actor.id, "USABILITY_SESSION_PLANNED", "UsabilitySession", s.id, {});
  return { id: s.id, tasks: o.tasks.length };
}
export async function setStatus(actor: Actor, id: string, status: string, summary?: string) {
  gate(actor);
  const s = await prisma.usabilitySession.findUnique({ where: { id } });
  if (!s) return fail(404, "Session not found.");
  if (!(SESSION_FLOW[s.status] ?? []).includes(status))
    return fail(409, `A ${s.status} session cannot become ${status}.`);
  return prisma.usabilitySession.update({
    where: { id },
    data: { status, summary: summary?.slice(0, 1000) ?? s.summary },
  });
}
export async function recordTask(
  actor: Actor,
  taskId: string,
  o: { completed: boolean; seconds?: number; errors?: number; note?: string },
) {
  gate(actor);
  const t = await prisma.usabilityTask.findUnique({ where: { id: taskId } });
  if (!t) return fail(404, "Task not found.");
  const s = await prisma.usabilitySession.findUnique({ where: { id: t.sessionId } });
  if (s?.status !== "running") return fail(409, "Start the session before recording tasks.");
  if ((o.seconds ?? 0) < 0 || (o.errors ?? 0) < 0)
    return fail(400, "Seconds and errors cannot be negative.");
  return prisma.usabilityTask.update({
    where: { id: taskId },
    data: {
      completed: o.completed,
      seconds: o.seconds ?? null,
      errors: o.errors ?? 0,
      note: o.note?.slice(0, 300) ?? null,
    },
  });
}
export async function results(actor: Actor, id: string) {
  gate(actor);
  const [s, tasks] = await Promise.all([
    prisma.usabilitySession.findUnique({ where: { id } }),
    prisma.usabilityTask.findMany({ where: { sessionId: id } }),
  ]);
  if (!s) return fail(404, "Session not found.");
  return { session: s, tasks, metrics: usabilityMetrics(tasks) };
}
export const list = (actor: Actor) => {
  gate(actor);
  return prisma.usabilitySession.findMany({ orderBy: { scheduledAt: "desc" }, take: 50 });
};
