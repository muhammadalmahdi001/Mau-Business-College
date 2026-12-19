// A37 SEC049 / SEC053 — shared storage for access-review campaigns (kept separate from the two review services, which differ in who is listed and which flags apply).
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import {
  campaignOpenProblem,
  campaignProgress,
  itemDecisionProblem,
  signOffProblem,
  type ReviewItem,
} from "./a37-sec-rules.js";
export async function open(
  actor: { id: string; role: string },
  kind: "data_access" | "privileged",
  title: string,
  dueAt: Date,
  items: ReviewItem[],
  now = new Date(),
) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "AUDITOR"].includes(actor.role))
    return fail(403, "Not allowed.");
  const bad = campaignOpenProblem(
    {
      kind,
      title,
      dueAt,
      openCampaigns: await prisma.accessReviewCampaign.count({ where: { kind, status: "open" } }),
    },
    now,
  );
  if (bad) return fail(400, bad);
  const c = await prisma.accessReviewCampaign.create({
    data: { kind, title: title.trim(), dueAt, openedById: actor.id },
  });
  await prisma.accessReviewItem.createMany({
    data: items.map((i) => ({
      campaignId: c.id,
      subjectId: i.userId,
      subjectLabel: i.subject,
      role: i.role,
      areas: i.areas as never,
      flags: i.flags as never,
    })),
    skipDuplicates: true,
  });
  await audit(actor.id, "ACCESS_REVIEW_OPENED", "AccessReviewCampaign", c.id, {
    kind,
    items: items.length,
  });
  return { id: c.id, items: items.length };
}
export async function decide(
  actor: { id: string; role: string },
  itemId: string,
  decision: string,
  note: string,
  now = new Date(),
) {
  const it =
    (await prisma.accessReviewItem.findUnique({ where: { id: itemId } })) ??
    fail(404, "Item not found.");
  const c = await prisma.accessReviewCampaign.findUnique({ where: { id: it.campaignId } });
  if (!c || c.status !== "open") return fail(409, "This review is closed.");
  const bad = itemDecisionProblem({
    reviewerId: actor.id,
    subjectId: it.subjectId,
    decision,
    note,
    subjectRole: it.role,
    reviewerRole: actor.role,
  });
  if (bad) return fail(400, bad);
  await prisma.accessReviewItem.update({
    where: { id: itemId },
    data: { decision, note: note.trim() || null, reviewerId: actor.id, decidedAt: now },
  });
  if (decision === "remove")
    await prisma.user
      .findUnique({ where: { id: it.subjectId }, select: { id: true } })
      .then(
        async (u) =>
          u &&
          notify(
            u.id,
            "Your access is being reduced",
            "A periodic access review decided to remove part of your access. Contact the ICT office if this is wrong.",
          ),
      );
  await audit(actor.id, "ACCESS_REVIEW_DECISION", "AccessReviewItem", itemId, {
    decision,
    subject: it.subjectId,
  });
  return campaignProgress(
    await prisma.accessReviewItem.findMany({
      where: { campaignId: it.campaignId },
      select: { decision: true },
    }),
  );
}
export async function signOff(
  actor: { id: string; role: string },
  campaignId: string,
  now = new Date(),
) {
  const c =
    (await prisma.accessReviewCampaign.findUnique({ where: { id: campaignId } })) ??
    fail(404, "Review not found.");
  if (c.status !== "open") return fail(409, "Already closed.");
  const items = await prisma.accessReviewItem.findMany({
    where: { campaignId },
    select: { decision: true, role: true, subjectLabel: true },
  });
  const p = campaignProgress(items);
  const bad = signOffProblem(p, actor.id, c.openedById, actor.role);
  if (bad) return fail(400, bad);
  const tally = { keep: 0, reduce: 0, remove: 0 } as Record<string, number>;
  for (const i of items) tally[i.decision!]++;
  await prisma.accessReviewCampaign.update({
    where: { id: campaignId },
    data: {
      status: "closed",
      signedOffById: actor.id,
      signedOffAt: now,
      summary: { ...p, ...tally } as never,
    },
  });
  await audit(actor.id, "ACCESS_REVIEW_SIGNED_OFF", "AccessReviewCampaign", campaignId, tally);
  return { closed: true, ...tally };
}
export const board = async (actor: { role: string }, kind: string, campaignId?: string) => {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "AUDITOR"].includes(actor.role))
    return fail(403, "Not allowed.");
  const c = campaignId
    ? await prisma.accessReviewCampaign.findUnique({ where: { id: campaignId } })
    : await prisma.accessReviewCampaign.findFirst({
        where: { kind },
        orderBy: { createdAt: "desc" },
      });
  if (!c) return { campaign: null, items: [] };
  const items = await prisma.accessReviewItem.findMany({
    where: { campaignId: c.id },
    orderBy: { subjectLabel: "asc" },
    take: 1000,
  });
  return { campaign: c, progress: campaignProgress(items), items };
};
