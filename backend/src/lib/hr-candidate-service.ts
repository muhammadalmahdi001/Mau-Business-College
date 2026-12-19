// B2 HRM-002 — candidate pipeline, interviews and hiring.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, fail, people, nameOf, notify, type Actor } from "./hr-common.js";
import {
  averageScore,
  candidateAddProblem,
  interviewProblem,
  nextStages,
  scoreProblem,
  stageProblem,
  type Score,
} from "./hr-recruitment-rules.js";

export async function addCandidate(
  actor: Actor,
  vacancyId: string,
  i: { fullName: string; email: string; phone?: string; source?: string },
) {
  await assertBusinessRecordAccess(actor, "hr_recruitment", { write: true });
  const v = await prisma.hrVacancy.findUnique({ where: { id: vacancyId } });
  if (!v) fail(404, "Vacancy not found.");
  const bad = candidateAddProblem({
    vacancyStatus: v.status,
    fullName: i.fullName,
    email: i.email,
    closesAt: v.closesAt,
    now: new Date(),
  });
  if (bad) fail(400, bad);
  const email = i.email.trim().toLowerCase();
  if (await prisma.hrCandidate.findUnique({ where: { vacancyId_email: { vacancyId, email } } }))
    fail(409, "This person has already applied for this vacancy.");
  const c = await prisma.hrCandidate.create({
    data: {
      vacancyId,
      fullName: i.fullName.trim(),
      email,
      phone: i.phone?.trim() || null,
      source: i.source?.trim() || null,
      addedById: actor.id,
      events: { create: { kind: "stage", toStage: "applied", actorId: actor.id } },
    },
  });
  await audit(actor, "CANDIDATE_ADD", "HrCandidate", c.id, { vacancyId });
  return c;
}

export async function pipeline(actor: Actor, vacancyId: string) {
  await assertBusinessRecordAccess(actor, "hr_recruitment");
  const v = await prisma.hrVacancy.findUnique({ where: { id: vacancyId } });
  if (!v) fail(404, "Vacancy not found.");
  const rows = await prisma.hrCandidate.findMany({
    where: { vacancyId },
    include: {
      interviews: { orderBy: { scheduledAt: "desc" } },
      events: { orderBy: { createdAt: "desc" }, take: 8 },
    },
    orderBy: { createdAt: "asc" },
  });
  const who = await people([
    ...rows.flatMap((c) => c.events.map((e) => e.actorId)),
    ...rows.flatMap((c) =>
      c.interviews.flatMap((x) => ((x.panel as { userId: string }[]) ?? []).map((p) => p.userId)),
    ),
  ]);
  return {
    vacancy: {
      id: v.id,
      title: v.title,
      headcount: v.headcount,
      status: v.status,
      hired: rows.filter((c) => c.stage === "hired").length,
    },
    candidates: rows.map((c) => {
      const done = c.interviews.filter((x) => x.status === "done");
      const all = done.flatMap((x) => (x.scores as Score[] | null) ?? []);
      return {
        id: c.id,
        fullName: c.fullName,
        email: c.email,
        phone: c.phone,
        source: c.source,
        stage: c.stage,
        rejectReason: c.rejectReason,
        next: nextStages(c.stage),
        average: averageScore(all),
        interviews: c.interviews.map((x) => ({
          id: x.id,
          scheduledAt: x.scheduledAt,
          location: x.location,
          status: x.status,
          panel: ((x.panel as { userId: string }[]) ?? []).map((p) =>
            nameOf(who, p.userId, "Unknown"),
          ),
          panelIds: ((x.panel as { userId: string }[]) ?? []).map((p) => p.userId),
          scores: x.scores,
        })),
        history: c.events.map((e) => ({
          id: e.id,
          kind: e.kind,
          from: e.fromStage,
          to: e.toStage,
          note: e.note,
          by: nameOf(who, e.actorId),
          at: e.createdAt,
        })),
      };
    }),
  };
}

export async function moveCandidate(actor: Actor, id: string, to: string, reason?: string) {
  await assertBusinessRecordAccess(actor, "hr_recruitment", { write: true });
  const c = await prisma.hrCandidate.findUnique({
    where: { id },
    include: { vacancy: true, interviews: true },
  });
  if (!c) fail(404, "Candidate not found.");
  const hired = await prisma.hrCandidate.count({
    where: { vacancyId: c.vacancyId, stage: "hired" },
  });
  const bad = stageProblem({
    from: c.stage,
    to,
    reason,
    hasInterviewScores: c.interviews.some(
      (x) => x.status === "done" && Array.isArray(x.scores) && (x.scores as unknown[]).length > 0,
    ),
    hiredCount: hired,
    headcount: c.vacancy.headcount,
  });
  if (bad) fail(409, bad);
  await prisma.hrCandidate.update({
    where: { id },
    data: {
      stage: to,
      rejectReason: to === "rejected" ? reason!.trim() : null,
      events: {
        create: {
          kind: "stage",
          fromStage: c.stage,
          toStage: to,
          note: reason?.trim() || null,
          actorId: actor.id,
        },
      },
    },
  });
  await audit(actor, "CANDIDATE_MOVE", "HrCandidate", id, { from: c.stage, to });
  return { ok: true };
}

export async function noteCandidate(actor: Actor, id: string, note: string) {
  await assertBusinessRecordAccess(actor, "hr_recruitment", { write: true });
  if (note.trim().length < 3) fail(400, "Write a note.");
  if (!(await prisma.hrCandidate.findUnique({ where: { id }, select: { id: true } })))
    fail(404, "Candidate not found.");
  await prisma.hrCandidateEvent.create({
    data: { candidateId: id, kind: "note", note: note.trim(), actorId: actor.id },
  });
  return { ok: true };
}

export async function scheduleInterview(
  actor: Actor,
  candidateId: string,
  i: { scheduledAt: string; location?: string; panelUserIds: string[] },
) {
  await assertBusinessRecordAccess(actor, "hr_recruitment", { write: true });
  const c = await prisma.hrCandidate.findUnique({ where: { id: candidateId } });
  if (!c) fail(404, "Candidate not found.");
  const when = new Date(i.scheduledAt);
  const bad = interviewProblem({
    scheduledAt: when,
    panel: i.panelUserIds,
    now: new Date(),
    candidateStage: c.stage,
  });
  if (bad) fail(400, bad);
  const found = await prisma.user.count({ where: { id: { in: i.panelUserIds }, isActive: true } });
  if (found !== i.panelUserIds.length) fail(400, "One of the panel members could not be found.");
  const iv = await prisma.hrInterview.create({
    data: {
      candidateId,
      scheduledAt: when,
      location: i.location?.trim() || null,
      panel: i.panelUserIds.map((userId) => ({ userId })),
      createdById: actor.id,
    },
  });
  if (c.stage === "shortlisted")
    await prisma.hrCandidate.update({
      where: { id: candidateId },
      data: {
        stage: "interview",
        events: {
          create: {
            kind: "stage",
            fromStage: "shortlisted",
            toStage: "interview",
            actorId: actor.id,
          },
        },
      },
    });
  await notify(
    i.panelUserIds,
    "You are on an interview panel",
    `${c.fullName} — ${when.toLocaleString()}${i.location ? `, ${i.location}` : ""}.`,
  );
  await audit(actor, "INTERVIEW_SCHEDULE", "HrInterview", iv.id, { candidateId });
  return iv;
}

export async function recordScores(actor: Actor, interviewId: string, scores: Score[]) {
  const iv = await prisma.hrInterview.findUnique({ where: { id: interviewId } });
  if (!iv) fail(404, "Interview not found.");
  const panel = ((iv.panel as { userId: string }[]) ?? []).map((p) => p.userId);
  // A panel member scores for themselves; entering anyone else's score is an HR action.
  const onlyOwn = panel.includes(actor.id) && scores.every((x) => x.userId === actor.id);
  if (!onlyOwn) await assertBusinessRecordAccess(actor, "hr_recruitment", { write: true });
  if (iv.status === "cancelled") fail(409, "This interview was cancelled.");
  const merged = [
    ...((iv.scores as Score[] | null) ?? []).filter(
      (s) => !scores.some((n) => n.userId === s.userId),
    ),
    ...scores,
  ];
  const bad = scoreProblem(merged, panel);
  if (bad) fail(400, bad);
  await prisma.hrInterview.update({
    where: { id: interviewId },
    data: { scores: merged, status: merged.length >= panel.length ? "done" : "scheduled" },
  });
  await audit(actor, "INTERVIEW_SCORE", "HrInterview", interviewId, { count: scores.length });
  return { ok: true, complete: merged.length >= panel.length, average: averageScore(merged) };
}

export async function myInterviews(actor: Actor) {
  const rows = await prisma.hrInterview.findMany({
    where: { status: "scheduled" },
    include: { candidate: { select: { fullName: true, vacancy: { select: { title: true } } } } },
    orderBy: { scheduledAt: "asc" },
    take: 200,
  });
  return rows
    .filter((r) => ((r.panel as { userId: string }[]) ?? []).some((p) => p.userId === actor.id))
    .map((r) => ({
      id: r.id,
      candidate: r.candidate.fullName,
      vacancy: r.candidate.vacancy.title,
      scheduledAt: r.scheduledAt,
      location: r.location,
      scored: ((r.scores as Score[] | null) ?? []).some((s) => s.userId === actor.id),
    }));
}
