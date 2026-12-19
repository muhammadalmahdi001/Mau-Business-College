// A33 CBA024 — assessor moderation: a seeded sample of each assessor's decided evidence goes to a moderator who agrees, disagrees or refers; a disagreement reopens the evidence.
import { prisma } from "./prisma.js";
import { moderationProblem, pickModerationSample } from "./a33-cba-rules.js";
import { audit, fail, notify } from "./a33-kit.js";

export async function drawSample(
  competencyId: string,
  percent: number,
  seed: string,
  actorId: string,
) {
  if (!Number.isInteger(percent) || percent < 5 || percent > 100)
    fail(400, "Sample between 5 and 100 percent.");
  const decided = await prisma.competencyEvidence.findMany({
    where: { competencyId, status: { in: ["accepted", "rejected"] }, reviewedById: { not: null } },
    select: { id: true, reviewedById: true },
  });
  const already = new Set(
    (
      await prisma.cbaModerationSample.findMany({
        where: { evidenceId: { in: decided.map((d) => d.id) } },
        select: { evidenceId: true },
      })
    ).map((x) => x.evidenceId),
  );
  const byAssessor = new Map<string, string[]>();
  for (const d of decided)
    if (!already.has(d.id))
      byAssessor.set(d.reviewedById!, [...(byAssessor.get(d.reviewedById!) ?? []), d.id]);
  let n = 0;
  for (const [assessorId, ids] of byAssessor) {
    const pick = pickModerationSample(ids, percent, `${competencyId}:${assessorId}:${seed}`);
    if (pick.length) {
      await prisma.cbaModerationSample.createMany({
        data: pick.map((evidenceId) => ({ evidenceId, assessorId })),
        skipDuplicates: true,
      });
      n += pick.length;
    }
  }
  await audit(actorId, "CBA_MODERATION_SAMPLE_DRAWN", "Competency", competencyId, { sampled: n });
  return { sampled: n, assessors: byAssessor.size };
}
export async function claimSample(id: string, moderatorId: string) {
  const s = await prisma.cbaModerationSample.findUnique({ where: { id } });
  if (!s) return fail(404, "Sample not found.");
  if (s.assessorId === moderatorId) fail(409, "You cannot moderate your own assessment.");
  if (s.moderatorId && s.moderatorId !== moderatorId) fail(409, "Another moderator has this item.");
  return prisma.cbaModerationSample.update({ where: { id }, data: { moderatorId } });
}
export async function moderate(
  id: string,
  input: { outcome: string; note?: string | null },
  actor: { id: string; role: string },
) {
  const s = await prisma.cbaModerationSample.findUnique({ where: { id } });
  if (!s) return fail(404, "Sample not found.");
  const bad = moderationProblem({
    status: s.status,
    assessorId: s.assessorId,
    moderatorId: actor.id,
    outcome: input.outcome,
    note: input.note ?? null,
  });
  if (bad) fail(409, bad);
  if (input.outcome === "disagree")
    await prisma.competencyEvidence.update({
      where: { id: s.evidenceId },
      data: {
        status: "pending",
        reviewNote: `Reopened by moderation: ${input.note}`.slice(0, 500),
      },
    });
  if (input.outcome !== "agree")
    await notify(
      s.assessorId,
      "Moderation finding",
      `${input.outcome === "disagree" ? "A moderator disagreed with" : "A moderator referred"} one of your decisions: ${input.note}`,
    );
  await audit(actor.id, "CBA_MODERATED", "CbaModerationSample", id, { outcome: input.outcome });
  return prisma.cbaModerationSample.update({
    where: { id },
    data: {
      moderatorId: actor.id,
      outcome: input.outcome,
      note: input.note?.trim() || null,
      status: "done",
      decidedAt: new Date(),
    },
  });
}
export const moderationQueue = (f: { status?: string; moderatorId?: string }) =>
  prisma.cbaModerationSample.findMany({
    where: {
      status: f.status ?? "pending",
      ...(f.moderatorId ? { moderatorId: f.moderatorId } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
export async function assessorAgreementRate(assessorId: string) {
  const r = await prisma.cbaModerationSample.findMany({
    where: { assessorId, status: "done" },
    select: { outcome: true },
  });
  const agree = r.filter((x) => x.outcome === "agree").length;
  return {
    moderated: r.length,
    agree,
    ratePercent: r.length ? Math.round((agree / r.length) * 100) : null,
  };
}
