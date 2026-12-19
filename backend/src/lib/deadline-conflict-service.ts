// A40 CAL019 — deadline-conflict detection. Looks at a learner's real deadlines and exams (own approved extensions already applied by the agenda) and names every 48-hour stretch with three or more; `warn` tells the learner once per stretch.
import { prisma } from "./prisma.js";
import { notify } from "./a35-kit.js";
import { deadlineClusters } from "./a40-cal-rules.js";
import { fullAgenda } from "./student-calendar-kit.js";
export async function detect(userId: string, days = 45, now = new Date()) {
  const items = (await fullAgenda(userId, days, now)).filter(
    (i) =>
      (i.kind === "deadline" || i.kind === "exam") &&
      !i.done &&
      i.startsAt.getTime() >= now.getTime(),
  );
  const clusters = deadlineClusters(
    items.map((i) => ({
      id: i.id,
      title: i.title,
      startsAt: i.startsAt,
      courseTitle: i.courseTitle,
    })),
  );
  return {
    checked: items.length,
    clusters: clusters.map((c) => ({
      from: c.from,
      to: c.to,
      count: c.items.length,
      items: c.items.map((x) => ({
        id: x.id,
        title: x.title,
        at: x.startsAt,
        course: x.courseTitle,
      })),
    })),
  };
}
export async function warn(userId: string, now = new Date()) {
  const r = await detect(userId, 45, now);
  let sent = 0;
  for (const c of r.clusters) {
    const key = `deadline-crunch:${c.from.toISOString().slice(0, 10)}`;
    if (await prisma.notification.findFirst({ where: { userId, title: key } })) continue;
    await prisma.notification.create({
      data: {
        userId,
        channel: "in_app",
        title: key,
        body: `${c.count} deadlines fall within 48 hours (${c.items.map((i) => i.title).join(", ")}). Plan your work early.`,
        sentAt: now,
      },
    });
    sent++;
  }
  void notify;
  return { clusters: r.clusters.length, warned: sent };
}
