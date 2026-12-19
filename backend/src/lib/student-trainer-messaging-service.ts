// A34 STU029 — student-to-trainer messaging: rate limits on sending (hooked into sendDirectMessage), the list of trainers a learner may write to with how quickly each usually replies, the learner's own "still waiting for a reply" view, and the trainer's responsiveness overview. Notices are in the recipient's language (STU040).
import { prisma } from "./prisma.js";
import { messageRateProblem, responsiveness } from "./a34-stu-rules.js";
import { fail, studentOf } from "./a34-kit.js";
import { trainersForStudent } from "./trainer-student-comms-db.js";

export async function rateProblemFor(senderId: string, now = new Date()): Promise<string | null> {
  const [minute, day] = await Promise.all([
    prisma.directMessage.count({
      where: { senderId, sentAt: { gte: new Date(now.getTime() - 60_000) } },
    }),
    prisma.directMessage.count({
      where: { senderId, sentAt: { gte: new Date(now.getTime() - 86_400_000) } },
    }),
  ]);
  return messageRateProblem(minute, day);
}
async function threadsBetween(learnerUserId: string, trainerUserId: string) {
  const msgs = await prisma.directMessage.findMany({
    where: {
      OR: [
        { senderId: learnerUserId, recipientId: trainerUserId },
        { senderId: trainerUserId, recipientId: learnerUserId },
      ],
    },
    orderBy: { sentAt: "asc" },
    select: { senderId: true, sentAt: true },
    take: 500,
  });
  const threads: { fromLearner: Date; reply: Date | null }[] = [];
  let open: { fromLearner: Date; reply: Date | null } | null = null;
  for (const m of msgs) {
    if (m.senderId === learnerUserId) {
      if (!open) {
        open = { fromLearner: m.sentAt, reply: null };
        threads.push(open);
      }
    } else if (open && !open.reply) (open.reply = m.sentAt), (open = null);
  }
  return threads;
}
export async function myTrainers(userId: string) {
  const st = await studentOf(userId);
  const list = await trainersForStudent(st.id);
  const out = [];
  for (const t of list as { userId: string; fullName: string; courses: string[] }[]) {
    const r = responsiveness(await threadsBetween(userId, t.userId), new Date());
    out.push({ ...t, typicalReplyHours: r.medianReplyHours, waitingForReply: r.waiting });
  }
  return out;
}
export async function waitingForReply(userId: string) {
  const sent = await prisma.directMessage.findMany({
    where: { senderId: userId },
    orderBy: { sentAt: "desc" },
    take: 300,
    select: { recipientId: true, sentAt: true, body: true },
  });
  const trainers = new Set(
    (
      await prisma.user.findMany({
        where: { id: { in: [...new Set(sent.map((m) => m.recipientId))] }, role: "TRAINER" },
        select: { id: true },
      })
    ).map((u) => u.id),
  );
  const out = [];
  const seen = new Set<string>();
  for (const m of sent) {
    if (!trainers.has(m.recipientId) || seen.has(m.recipientId)) continue;
    seen.add(m.recipientId);
    const replied = await prisma.directMessage.count({
      where: { senderId: m.recipientId, recipientId: userId, sentAt: { gt: m.sentAt } },
    });
    if (!replied)
      out.push({
        trainerUserId: m.recipientId,
        sentAt: m.sentAt,
        preview: m.body.slice(0, 80),
        waitingHours: Math.round((Date.now() - m.sentAt.getTime()) / 3_600_000),
      });
  }
  return out;
}
export async function trainerResponsiveness(
  trainerUserId: string,
  actor: { id: string; role: string },
) {
  if (
    actor.id !== trainerUserId &&
    !["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "QA_OFFICER"].includes(
      actor.role,
    )
  )
    fail(403, "You can see only your own response times.");
  const senders = [
    ...new Set(
      (
        await prisma.directMessage.findMany({
          where: { recipientId: trainerUserId },
          select: { senderId: true },
          take: 2000,
        })
      ).map((m) => m.senderId),
    ),
  ];
  const learners = (
    await prisma.user.findMany({
      where: { id: { in: senders }, role: "STUDENT" },
      select: { id: true },
    })
  ).map((u) => u.id);
  const all: { fromLearner: Date; reply: Date | null }[] = [];
  for (const l of learners.slice(0, 200)) all.push(...(await threadsBetween(l, trainerUserId)));
  return { learners: learners.length, ...responsiveness(all, new Date()) };
}
