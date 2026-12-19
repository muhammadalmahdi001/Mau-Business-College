// A43 LIVE014 — polls and live quizzes: the host drafts, opens and closes a poll; each learner votes once; quizzes show the correct option after closing; results can be anonymous.
import { prisma } from "./prisma.js";
import { pollProblems, tallyPoll } from "./a43-live-rules.js";
import { mustHost, mustJoin, isHostLike, logEvent } from "./a43-live-support.js";
import { fail, type Actor } from "./a43-kit.js";
export async function create(
  actor: Actor,
  sessionId: string,
  p: {
    question: string;
    options: string[];
    kind: "poll" | "quiz";
    correctIndex?: number | null;
    anonymous?: boolean;
  },
) {
  await mustHost(actor, sessionId);
  const pr = pollProblems(p.question, p.options, p.kind, p.correctIndex);
  if (pr.length) fail(400, pr.join(" "));
  return prisma.a43LivePoll.create({
    data: {
      sessionId,
      question: p.question.trim(),
      kind: p.kind,
      options: p.options.map((o) => o.trim()),
      correctIndex: p.kind === "quiz" ? (p.correctIndex ?? null) : null,
      anonymous: !!p.anonymous,
      createdById: actor.id,
    },
  });
}
export async function open(actor: Actor, pollId: string) {
  const p = await prisma.a43LivePoll.findUnique({ where: { id: pollId } });
  if (!p) return fail(404, "Poll not found.");
  await mustHost(actor, p.sessionId);
  if (await prisma.a43LivePoll.count({ where: { sessionId: p.sessionId, status: "open" } }))
    fail(409, "Close the open poll first.");
  if (p.status === "closed") fail(409, "A closed poll cannot be reopened; make a new one.");
  return prisma.a43LivePoll.update({
    where: { id: pollId },
    data: { status: "open", openedAt: new Date() },
  });
}
export async function close(actor: Actor, pollId: string) {
  const p = await prisma.a43LivePoll.findUnique({ where: { id: pollId } });
  if (!p) return fail(404, "Poll not found.");
  await mustHost(actor, p.sessionId);
  await prisma.a43LivePoll.update({
    where: { id: pollId },
    data: { status: "closed", closedAt: new Date() },
  });
  return results(actor, pollId);
}
export async function vote(actor: Actor, pollId: string, optionIndex: number) {
  const p = await prisma.a43LivePoll.findUnique({ where: { id: pollId } });
  if (!p) return fail(404, "Poll not found.");
  const s = await mustJoin(actor, p.sessionId);
  if (p.status !== "open") fail(409, "This poll is not open.");
  if (isHostLike(actor, s) && actor.role !== "STUDENT" && s.hostUserId === actor.id)
    fail(403, "The host does not vote.");
  const opts = p.options as string[];
  if (optionIndex < 0 || optionIndex >= opts.length) fail(400, "Pick one of the options.");
  try {
    await prisma.a43LivePollVote.create({ data: { pollId, userId: actor.id, optionIndex } });
  } catch {
    return fail(409, "You already voted.");
  }
  await logEvent(p.sessionId, actor.id, "poll", { pollId });
  return { voted: true };
}
export async function results(actor: Actor, pollId: string) {
  const p = await prisma.a43LivePoll.findUnique({ where: { id: pollId } });
  if (!p) return fail(404, "Poll not found.");
  const s = await mustJoin(actor, p.sessionId);
  const host = isHostLike(actor, s);
  const votes = await prisma.a43LivePollVote.findMany({ where: { pollId } });
  const t = tallyPoll(p.options as string[], votes, p.correctIndex, p.anonymous || !host);
  const show = host || p.status === "closed";
  const mine = votes.find((v) => v.userId === actor.id)?.optionIndex ?? null;
  return {
    id: p.id,
    question: p.question,
    kind: p.kind,
    status: p.status,
    total: t.total,
    results: show
      ? t.results.map((r) => ({
          ...r,
          correct:
            p.kind === "quiz" && p.status === "closed" ? r.correct : host ? r.correct : undefined,
        }))
      : undefined,
    correctPercent: host || p.status === "closed" ? t.correctPercent : null,
    mine,
    youWereRight:
      p.kind === "quiz" && p.status === "closed" && mine != null ? mine === p.correctIndex : null,
  };
}
export async function list(actor: Actor, sessionId: string) {
  const s = await mustJoin(actor, sessionId);
  const rows = await prisma.a43LivePoll.findMany({
    where: { sessionId, ...(isHostLike(actor, s) ? {} : { status: { not: "draft" } }) },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    question: r.question,
    kind: r.kind,
    status: r.status,
    options: r.options,
  }));
}
