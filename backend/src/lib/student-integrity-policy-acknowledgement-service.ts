// A45 INT002 — student policy acknowledgement: a learner types the acknowledgement sentence for the current version of each academic policy; a new version asks again, and the registry sees who has not yet acknowledged.
import { prisma } from "./prisma.js";
import { ackProblem, pendingAcks, ACK_PHRASE } from "./a45-int-rules.js";
import { fail, audit, mustViewInt, type Actor } from "./a45-int-kit.js";

export async function acknowledge(actor: Actor, policyId: string, statement: string) {
  const p = await prisma.policyDocument.findUnique({ where: { id: policyId } });
  if (!p || p.category !== "academic") return fail(404, "Policy not found.");
  const bad = ackProblem(statement);
  if (bad) fail(400, bad);
  const hit = await prisma.a45IntAcknowledgement.findFirst({
    where: { userId: actor.id, policyId, version: p.version },
  });
  if (hit) return hit;
  const row = await prisma.a45IntAcknowledgement.create({
    data: { userId: actor.id, policyId, version: p.version, statement: ACK_PHRASE },
  });
  await audit(actor.id, "int.policy.ack", "A45IntAcknowledgement", row.id, {
    policyId,
    version: p.version,
  });
  return row;
}
export async function pending(actor: Actor) {
  const [ps, acks] = await Promise.all([
    prisma.policyDocument.findMany({
      where: { category: "academic" },
      select: { id: true, title: true, version: true },
      take: 100,
    }),
    prisma.a45IntAcknowledgement.findMany({
      where: { userId: actor.id },
      select: { policyId: true, version: true },
      take: 500,
    }),
  ]);
  return { phrase: ACK_PHRASE, pending: pendingAcks(ps, acks) };
}
export async function mine(actor: Actor) {
  return prisma.a45IntAcknowledgement.findMany({
    where: { userId: actor.id },
    orderBy: { ackedAt: "desc" },
    take: 100,
  });
}
export async function missing(actor: Actor, policyId: string, limit = 200) {
  mustViewInt(actor);
  const p = await prisma.policyDocument.findUnique({ where: { id: policyId } });
  if (!p) return fail(404, "Policy not found.");
  const done = new Set(
    (
      await prisma.a45IntAcknowledgement.findMany({
        where: { policyId, version: { gte: p.version } },
        select: { userId: true },
        take: 50_000,
      })
    ).map((a) => a.userId),
  );
  const students = await prisma.student.findMany({
    select: { userId: true, fullName: true, studentNumber: true },
    take: 20_000,
  });
  const todo = students.filter((s) => s.userId && !done.has(s.userId));
  return {
    version: p.version,
    acknowledged: done.size,
    notYet: todo.length,
    learners: todo.slice(0, Math.min(Math.max(limit, 1), 1000)),
  };
}
