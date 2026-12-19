// A41 WEL008 — private support communication. A two-way message thread per student between the learner and support staff (counsellor, coordinators, registrar, trainers). Only the student and staff allowed by the thread's confidentiality level can read it; staff messages notify the student, student messages notify the staff member who last replied; read receipts are per message.
import { prisma } from "./prisma.js";
import { MESSAGE_MAX, messageProblem } from "./a41-wel-rules.js";
import * as conf from "./support-confidentiality-control-service.js";
import { audit, fail, notify, userIdOfStudent, SUPPORT_ROLES, type Actor } from "./a41-kit.js";
const MAY_WRITE = [...SUPPORT_ROLES, "TRAINER"];
export const limit = () => MESSAGE_MAX;
async function ownerOf(studentId: string) {
  return (await userIdOfStudent(studentId)) ?? fail(404, "Learner not found.");
}
export async function send(
  actor: Actor,
  studentId: string | null,
  body: string,
  subject?: { kind: string; id: string },
) {
  const bad = messageProblem(body);
  if (bad) return fail(400, bad);
  let thread = studentId,
    authorRole = "staff";
  if (actor.role === "STUDENT") {
    const st = await prisma.student.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    if (!st) return fail(403, "This is for enrolled learners.");
    thread = st.id;
    authorRole = "student";
  } else {
    if (!MAY_WRITE.includes(actor.role)) return fail(403, "Not allowed.");
    if (!thread) return fail(400, "Say which learner.");
  }
  const owner = await ownerOf(thread!);
  if (actor.role !== "STUDENT") await conf.guard(actor, "message_thread", thread!, owner);
  const row = await prisma.supportMessage.create({
    data: {
      threadStudentId: thread!,
      authorUserId: actor.id,
      authorRole,
      body: body.trim(),
      subjectKind: subject?.kind ?? null,
      subjectId: subject?.id ?? null,
    },
  });
  if (authorRole === "staff")
    await notify(
      owner,
      "New private message from student support",
      "Open Wellbeing to read it. Only you and support staff can see it.",
    );
  else {
    const last = await prisma.supportMessage.findFirst({
      where: { threadStudentId: thread!, authorRole: "staff" },
      orderBy: { createdAt: "desc" },
      select: { authorUserId: true },
    });
    if (last)
      await notify(
        last.authorUserId,
        "A learner replied",
        "A learner replied to your private support message.",
      );
  }
  await audit(actor.id, "SUPPORT_MESSAGE_SENT", "SupportMessage", row.id, { thread });
  return row;
}
export async function thread(actor: Actor, studentId?: string) {
  let sid = studentId ?? null;
  if (actor.role === "STUDENT")
    sid =
      (await prisma.student.findUnique({ where: { userId: actor.id }, select: { id: true } }))
        ?.id ?? null;
  else if (!MAY_WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  if (!sid) return fail(400, "Say which learner.");
  const owner = await ownerOf(sid),
    level = await conf.guard(actor, "message_thread", sid, owner);
  const rows = await prisma.supportMessage.findMany({
    where: { threadStudentId: sid },
    orderBy: { createdAt: "asc" },
    take: 300,
  });
  const mine = actor.role === "STUDENT" ? "student" : "staff";
  const unread = rows.filter((r) => !r.readAt && r.authorRole !== mine).map((r) => r.id);
  if (unread.length)
    await prisma.supportMessage.updateMany({
      where: { id: { in: unread } },
      data: { readAt: new Date() },
    });
  return {
    studentId: sid,
    level,
    messages: rows.map((r) => ({
      id: r.id,
      from: r.authorRole,
      mine: r.authorUserId === actor.id,
      body: r.body,
      at: r.createdAt,
      read: !!r.readAt || unread.includes(r.id),
    })),
  };
}
export async function unreadCount(actor: Actor) {
  if (actor.role === "STUDENT") {
    const st = await prisma.student.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    return {
      unread: st
        ? await prisma.supportMessage.count({
            where: { threadStudentId: st.id, authorRole: "staff", readAt: null },
          })
        : 0,
    };
  }
  if (!MAY_WRITE.includes(actor.role)) return { unread: 0 };
  return {
    unread: await prisma.supportMessage.count({ where: { authorRole: "student", readAt: null } }),
  };
}
export async function inbox(actor: Actor) {
  if (!MAY_WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.supportMessage.findMany({
    where: { authorRole: "student", readAt: null },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: { threadStudentId: true, createdAt: true },
  });
  const by = new Map<string, { n: number; oldest: Date }>();
  for (const r of rows) {
    const e = by.get(r.threadStudentId) ?? { n: 0, oldest: r.createdAt };
    e.n++;
    by.set(r.threadStudentId, e);
  }
  const names = new Map(
    (
      await prisma.student.findMany({
        where: { id: { in: [...by.keys()] } },
        select: { id: true, fullName: true },
      })
    ).map((s) => [s.id, s.fullName]),
  );
  return [...by].map(([studentId, v]) => ({
    studentId,
    studentName: names.get(studentId) ?? "Learner",
    unread: v.n,
    waitingSince: v.oldest,
  }));
}
