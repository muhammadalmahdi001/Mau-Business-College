// A43 LIVE022 — session participation analytics: minutes present, reconnects, late joins, chat/poll/hand interactions and an engagement score per learner, plus a class summary and the learners who need a follow-up; csv/pdf/xlsx via the route.
import { prisma } from "./prisma.js";
import { participation, sessionSummary } from "./a43-live-rules.js";
import { mustHost, enrolledUserIds, displayNameOf } from "./a43-live-support.js";
import { asTableOf, mustBeRole, type Actor } from "./a43-kit.js";
export async function forSession(actor: Actor, sessionId: string) {
  const s = await mustHost(actor, sessionId);
  const events = await prisma.a43LiveEvent.findMany({
    where: { sessionId, kind: { in: ["join", "leave", "chat", "poll", "hand", "reaction"] } },
    take: 50000,
  });
  const end =
    s.endedAt ??
    new Date(Math.min(Date.now(), s.scheduledAt.getTime() + s.durationMinutes * 60_000));
  const invited = await enrolledUserIds(s.courseId);
  const rows = participation(
    s.scheduledAt,
    end,
    events
      .filter((e) => e.userId !== s.hostUserId)
      .map((e) => ({ userId: e.userId, kind: e.kind, at: e.at })),
  );
  const named = [];
  for (const u of invited) {
    const r = rows.find((x) => x.userId === u);
    named.push({
      userId: u,
      name: await displayNameOf(u),
      minutes: r?.minutes ?? 0,
      presencePct: r?.presencePct ?? 0,
      joins: r?.joins ?? 0,
      reconnects: r?.reconnects ?? 0,
      late: r?.late?.status ?? (r ? "on_time" : "absent"),
      minutesLate: r?.late?.minutesLate ?? 0,
      interactions: r?.interactions ?? 0,
      engagement: r?.engagement ?? 0,
      attended: r?.attended ?? false,
    });
  }
  return {
    session: { id: s.id, title: s.title, scheduledAt: s.scheduledAt },
    summary: sessionSummary(rows, invited.length),
    learners: named.sort((a, b) => b.engagement - a.engagement),
  };
}
export async function table(actor: Actor, sessionId: string) {
  const r = await forSession(actor, sessionId);
  return asTableOf(
    "live-participation",
    `Participation: ${r.session.title}`,
    [
      { key: "name", label: "Learner" },
      { key: "minutes", label: "Minutes" },
      { key: "presencePct", label: "Present %" },
      { key: "late", label: "Arrival" },
      { key: "reconnects", label: "Reconnects" },
      { key: "interactions", label: "Interactions" },
      { key: "engagement", label: "Engagement" },
    ],
    r.learners as unknown as Record<string, unknown>[],
    `Attendance ${r.summary.attendanceRate}%, average presence ${r.summary.avgPresence}%.`,
  );
}
export async function trend(actor: Actor, courseId: string) {
  mustBeRole(
    actor,
    [
      "TRAINER",
      "SUPER_ADMIN",
      "PRINCIPAL",
      "DEPARTMENT_HEAD",
      "PROGRAMME_COORDINATOR",
      "QA_OFFICER",
    ],
    "For staff.",
  );
  const ss = await prisma.liveClassSession.findMany({
    where: { courseId, status: "ENDED" },
    orderBy: { scheduledAt: "desc" },
    take: 12,
    select: { id: true },
  });
  const out = [];
  for (const s of ss.reverse()) {
    const r = await forSession(actor, s.id);
    out.push({
      sessionId: s.id,
      title: r.session.title,
      at: r.session.scheduledAt,
      attendanceRate: r.summary.attendanceRate,
      avgPresence: r.summary.avgPresence,
    });
  }
  return out;
}
