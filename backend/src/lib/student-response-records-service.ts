// A45 INT014 — student response and explanation records: the reviewer asks the learner to explain, with a fair deadline; the learner writes their explanation inside the case; both are kept with timestamps, and a late or missing answer is shown as such rather than counted against them silently.
import { prisma } from "./prisma.js";
import { requestProblem, explanationProblem, responseStatus } from "./a45-int-rules.js";
import { fail, audit, notify, openCase, type Actor } from "./a45-int-kit.js";

export async function request(actor: Actor, caseId: string, i: { body: string; dueAt: Date }) {
  const { c } = await openCase(actor, caseId, "full", "response.request");
  if (c.status === "dismissed") fail(409, "This case is closed.");
  const bad = requestProblem(i);
  if (bad) fail(400, bad);
  if (!c.studentUserId) return fail(409, "This learner has no login to respond with.");
  const row = await prisma.a45IntResponse.create({
    data: {
      caseId,
      userId: c.studentUserId,
      kind: "request",
      body: i.body.trim(),
      dueAt: i.dueAt,
      authorId: actor.id,
    },
  });
  await prisma.integrityCaseEvent.create({
    data: { caseId, actorId: actor.id, action: "explanation_requested", note: null },
  });
  await notify(
    c.studentUserId,
    "Please explain your work",
    `You have been asked to explain your work in an academic-integrity review. Please reply by ${i.dueAt.toISOString().slice(0, 10)}.`,
  ).catch(() => undefined);
  await audit(actor.id, "int.response.request", "A45IntResponse", row.id, { caseId });
  return row;
}
export async function explain(actor: Actor, caseId: string, body: string) {
  const { c } = await openCase(actor, caseId, "own", "response.explain");
  if (c.studentUserId !== actor.id)
    return fail(403, "Only the learner can write their explanation.");
  const bad = explanationProblem(body);
  if (bad) fail(400, bad);
  const open = await prisma.a45IntResponse.findFirst({
    where: { caseId, kind: "request" },
    orderBy: { createdAt: "desc" },
  });
  if (!open) return fail(409, "No explanation has been requested yet.");
  const row = await prisma.a45IntResponse.create({
    data: { caseId, userId: actor.id, kind: "explanation", body: body.trim(), authorId: actor.id },
  });
  await prisma.integrityCaseEvent.create({
    data: { caseId, actorId: actor.id, action: "explanation_received", note: null },
  });
  await audit(actor.id, "int.response.explain", "A45IntResponse", row.id, { caseId });
  return row;
}
export async function thread(actor: Actor, caseId: string, now = new Date()) {
  await openCase(actor, caseId, "own", "response.thread");
  const rs = await prisma.a45IntResponse.findMany({
    where: { caseId },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const reqs = rs.filter((r) => r.kind === "request");
  const exps = rs.filter((r) => r.kind === "explanation");
  return {
    items: rs,
    requests: reqs.map((q) => {
      const ans = exps.find((e) => e.createdAt > q.createdAt) ?? null;
      return {
        id: q.id,
        dueAt: q.dueAt,
        status: responseStatus({ dueAt: q.dueAt }, ans?.createdAt ?? null, now),
        answeredAt: ans?.createdAt ?? null,
      };
    }),
  };
}
export async function requested(caseId: string) {
  return prisma.a45IntResponse.count({ where: { caseId, kind: "request" } });
}
