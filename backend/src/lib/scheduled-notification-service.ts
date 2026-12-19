// A35 COM010 — scheduled notifications: write a message now, choose when it goes out (at least a minute ahead, at most 180 days), see and cancel what is waiting; a sweep every minute sends what is due through the same authorization and delivery pipeline (a large audience still needs a second approver at send time).
import { prisma } from "./prisma.js";
import { scheduleRunProblem, scheduledDue } from "./a35-com-rules.js";
import { groupSendProblem } from "./a35-com-rules.js";
import { audienceProblem } from "./notification-audience-rules.js";
import { canTeachCourse } from "./course-access.js";
import { requestBulk } from "./bulk-authorization-service.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export async function scheduleNotification(
  actor: Actor,
  i: {
    audience: Record<string, unknown>;
    title: string;
    body: string;
    channels?: string[];
    priority?: "normal" | "urgent";
    runAt: Date;
  },
) {
  const a = audienceProblem(i.audience as never);
  if (a) fail(400, a);
  const bad = scheduleRunProblem(i.runAt, new Date());
  if (bad) fail(400, bad);
  const aud = i.audience as { kind?: string; courseId?: string };
  const denied = groupSendProblem(
    actor.role,
    aud.kind ?? "users",
    aud.kind === "course" && !!aud.courseId && (await canTeachCourse(actor, aud.courseId)),
  );
  if (denied) fail(403, denied);
  if (i.title.trim().length < 3 || i.body.trim().length < 5)
    fail(400, "Give the message a title and a body.");
  if (
    (await prisma.scheduledNotification.count({
      where: { createdById: actor.id, status: "pending" },
    })) >= 50
  )
    fail(409, "You already have 50 scheduled messages waiting.");
  const row = await prisma.scheduledNotification.create({
    data: {
      audience: i.audience as object,
      title: i.title.trim(),
      body: i.body.trim(),
      channels: (i.channels?.length ? i.channels : ["in_app"]) as unknown as object,
      priority: i.priority ?? "normal",
      runAt: i.runAt,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "COMM_SCHEDULED", "ScheduledNotification", row.id, { runAt: i.runAt });
  return row;
}
export const myScheduled = (actor: Actor, status = "pending") =>
  prisma.scheduledNotification.findMany({
    where: {
      ...(["SUPER_ADMIN", "REGISTRAR"].includes(actor.role) ? {} : { createdById: actor.id }),
      status,
    },
    orderBy: { runAt: "asc" },
    take: 100,
  });
export async function cancelScheduled(id: string, actor: Actor) {
  const r = await prisma.scheduledNotification.findUnique({ where: { id } });
  if (!r) return fail(404, "Not found.");
  if (r.createdById !== actor.id && !["SUPER_ADMIN", "REGISTRAR"].includes(actor.role))
    fail(403, "You can't cancel this.");
  if (r.status !== "pending") fail(409, `That message is already ${r.status}.`);
  await audit(actor.id, "COMM_SCHEDULE_CANCELLED", "ScheduledNotification", id);
  return prisma.scheduledNotification.update({ where: { id }, data: { status: "cancelled" } });
}
export async function sweepScheduled(now = new Date()) {
  const rows = scheduledDue(
    await prisma.scheduledNotification.findMany({
      where: { status: "pending", runAt: { lte: now } },
      take: 100,
    }),
    now,
  );
  let sent = 0,
    failed = 0;
  for (const r of rows) {
    const claim = await prisma.scheduledNotification.updateMany({
      where: { id: r.id, status: "pending" },
      data: { status: "sending" },
    });
    if (!claim.count) continue;
    try {
      const author = await prisma.user.findUnique({
        where: { id: r.createdById },
        select: { id: true, role: true, isActive: true },
      });
      if (!author?.isActive) throw new Error("The author's account is inactive");
      const out = await requestBulk(
        {
          title: r.title,
          body: r.body,
          audience: r.audience as Record<string, unknown>,
          channels: r.channels as string[],
          priority: r.priority as "normal" | "urgent",
        },
        { id: author.id, role: author.role },
      );
      await prisma.scheduledNotification.update({
        where: { id: r.id },
        data: { status: "sent", sentAt: now, recipientCount: out.recipientCount },
      });
      sent++;
    } catch (e) {
      await prisma.scheduledNotification.update({
        where: { id: r.id },
        data: { status: "failed" },
      });
      await audit(r.createdById, "COMM_SCHEDULE_FAILED", "ScheduledNotification", r.id, {
        error: e instanceof Error ? e.message : "error",
      });
      failed++;
    }
  }
  return { due: rows.length, sent, failed };
}
let timer: NodeJS.Timeout | null = null;
export function startScheduledSweep(): boolean {
  if (timer || process.env.SCHEDULED_NOTIFICATION_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepScheduled().catch((e) => console.error("[scheduled-notifications]", e)),
    60_000,
  );
  timer.unref?.();
  return true;
}
export function stopScheduledSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
