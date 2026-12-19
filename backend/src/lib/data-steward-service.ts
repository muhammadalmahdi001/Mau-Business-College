// A38 GOV003 — data stewardship roles. A steward looks after day-to-day quality of an asset (fixes errors, answers questions, runs validation) while the owner is accountable. The steward must be a
// different person from the owner and an active staff member; each steward sees their own asset list and open quality failures. Up to three stewards per asset.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { ownerConflict } from "./a38-prv-rules.js";
const ASSIGNERS = ["SUPER_ADMIN", "PRINCIPAL", "ICT_ADMIN", "REGISTRAR", "QA_OFFICER"];
export async function assign(
  actor: { id: string; role: string },
  assetId: string,
  userId: string,
  now = new Date(),
) {
  if (!ASSIGNERS.includes(actor.role)) return fail(403, "Not allowed.");
  const [asset, u, cur] = await Promise.all([
    prisma.dataAsset.findUnique({ where: { id: assetId } }),
    prisma.user.findUnique({ where: { id: userId }, select: { isActive: true, role: true } }),
    prisma.dataOwnership.findMany({ where: { assetId, endedAt: null }, take: 10 }),
  ]);
  if (!asset) return fail(404, "No such dataset.");
  if (!u?.isActive) return fail(400, "The steward must have an active account.");
  if (
    ["STUDENT", "APPLICANT", "ALUMNUS", "OBSERVER", "EMPLOYER", "EXTERNAL_EXAMINER"].includes(
      u.role,
    )
  )
    return fail(400, "Stewards are college staff.");
  const bad = cur.some((c) => c.userId === userId && c.kind === "owner")
    ? "The owner and steward must be different people."
    : cur.some((c) => c.userId === userId && c.kind === "steward")
      ? "Already a steward."
      : cur.filter((c) => c.kind === "steward").length >= 3
        ? "A dataset has at most three stewards."
        : ownerConflict([], userId, "steward");
  if (bad) return fail(409, bad);
  const row = await prisma.dataOwnership.create({
    data: { assetId, userId, kind: "steward", assignedById: actor.id, assignedAt: now },
  });
  await notify(userId, "You are now a data steward", `Dataset: ${asset.name}`);
  await audit(actor.id, "DATA_STEWARD_ASSIGNED", "DataAsset", assetId, { userId });
  return row;
}
export async function release(
  actor: { id: string; role: string },
  ownershipId: string,
  now = new Date(),
) {
  if (!ASSIGNERS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.dataOwnership.updateMany({
    where: { id: ownershipId, kind: "steward", endedAt: null },
    data: { endedAt: now },
  });
  if (!r.count) return fail(404, "No active stewardship.");
  await audit(actor.id, "DATA_STEWARD_RELEASED", "DataOwnership", ownershipId);
  return { released: true };
}
export async function myAssets(userId: string) {
  const os = await prisma.dataOwnership.findMany({
    where: { userId, kind: "steward", endedAt: null },
    take: 100,
  });
  const assets = await prisma.dataAsset.findMany({
    where: { id: { in: os.map((o) => o.assetId) } },
    take: 100,
  });
  const reports = await prisma.dataValidationReport.findMany({
    where: { entity: { in: assets.map((a) => a.name) } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return assets.map((a) => ({
    id: a.id,
    name: a.name,
    classification: a.classification,
    latestFailures: reports.find((r) => r.entity === a.name)?.failures ?? null,
  }));
}
export const stewardsOf = (assetId: string) =>
  prisma.dataOwnership.findMany({ where: { assetId, kind: "steward", endedAt: null }, take: 5 });
