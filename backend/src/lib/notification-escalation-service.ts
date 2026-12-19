// A35 COM032 — notification escalation: an urgent in-app notice that is still unread after 4 hours is escalated once to the person's manager (learner → programme coordinator/registrar; trainer → department head/principal; others → principal), so urgent news is never lost in a full inbox.
import { prisma } from "./prisma.js";
import { ESCALATE_AFTER_HOURS, escalationDue, escalationRoles } from "./a35-com-rules.js";
import { deliver } from "./delivery-core.js";
import { activeUsersWithRole, audit } from "./a35-kit.js";

export async function sweepEscalations(now = new Date()) {
  const cutoff = new Date(now.getTime() - ESCALATE_AFTER_HOURS * 3_600_000);
  const cand = await prisma.notificationDelivery.findMany({
    where: {
      priority: "urgent",
      status: "sent",
      channel: "in_app",
      escalatedAt: null,
      createdAt: { lte: cutoff },
      notificationId: { not: null },
      userId: { not: null },
    },
    take: 500,
  });
  let escalated = 0;
  for (const d of cand) {
    const n = await prisma.notification.findUnique({
      where: { id: d.notificationId! },
      select: { readAt: true },
    });
    if (!escalationDue(d, n?.readAt ?? null, now)) continue;
    const u = await prisma.user.findUnique({
      where: { id: d.userId! },
      select: { role: true, email: true },
    });
    let to: string | null = null;
    for (const role of escalationRoles(u?.role ?? "STUDENT")) {
      const ids = await activeUsersWithRole(role, 1);
      if (ids[0] && ids[0] !== d.userId) {
        to = ids[0];
        break;
      }
    }
    const claimed = await prisma.notificationEscalation
      .create({
        data: { notificationId: d.notificationId!, userId: d.userId!, escalatedToId: to ?? "none" },
      })
      .then(() => true)
      .catch(() => false);
    if (!claimed) continue;
    if (to)
      await deliver({
        userId: to,
        title: `Unread urgent notice (${u?.email ?? "a user"})`,
        body: `"${d.title}" has been unread for ${ESCALATE_AFTER_HOURS} hours.`,
        category: "system",
        priority: "urgent",
        channels: ["in_app", "email"],
        ref: `esc:${d.id}`,
      });
    await prisma.notificationDelivery.update({ where: { id: d.id }, data: { escalatedAt: now } });
    await audit(null, "COMM_ESCALATED", "NotificationDelivery", d.id, { to });
    escalated++;
  }
  return { examined: cand.length, escalated };
}
export const escalationLog = (limit = 100) =>
  prisma.notificationEscalation.findMany({
    orderBy: { escalatedAt: "desc" },
    take: Math.min(300, limit),
  });
let timer: NodeJS.Timeout | null = null;
export function startEscalationSweep(): boolean {
  if (timer || process.env.ESCALATION_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepEscalations().catch((e) => console.error("[escalation]", e)),
    30 * 60_000,
  );
  timer.unref?.();
  return true;
}
export function stopEscalationSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
