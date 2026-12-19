// A38 GOV002 — data ownership assignment. Every data asset has exactly one accountable owner (a senior staff member who decides who may use it). Assigning needs an active staff account; a second
// owner is refused (transfer instead); the previous owner is told. Assets without an owner are listed so none is left unmanaged.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { ownerConflict } from "./a38-prv-rules.js";
const ASSIGNERS = ["SUPER_ADMIN", "PRINCIPAL", "ICT_ADMIN"],
  OWNER_ROLES = [
    "SUPER_ADMIN",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "REGISTRAR",
    "FINANCE_OFFICER",
    "HR_OFFICER",
    "LIBRARIAN",
    "ICT_ADMIN",
    "QA_OFFICER",
    "DEPARTMENT_HEAD",
    "EXAMINATION_OFFICER",
    "ADMISSIONS_OFFICER",
  ];
export async function assign(
  actor: { id: string; role: string },
  assetId: string,
  userId: string,
  now = new Date(),
) {
  if (!ASSIGNERS.includes(actor.role)) return fail(403, "Not allowed.");
  const [asset, u, cur] = await Promise.all([
    prisma.dataAsset.findUnique({ where: { id: assetId } }),
    prisma.user.findUnique({ where: { id: userId }, select: { role: true, isActive: true } }),
    prisma.dataOwnership.findMany({ where: { assetId, endedAt: null }, take: 10 }),
  ]);
  if (!asset) return fail(404, "No such dataset.");
  if (!u || !u.isActive) return fail(400, "The owner must have an active account.");
  if (!OWNER_ROLES.includes(u.role))
    return fail(400, "Owners are senior staff (registrar, finance, HR, ICT, department heads…).");
  const bad = ownerConflict(cur, userId, "owner");
  if (bad) return fail(409, bad);
  const row = await prisma.dataOwnership.create({
    data: { assetId, userId, kind: "owner", assignedById: actor.id, assignedAt: now },
  });
  await notify(userId, "You are now a data owner", `Dataset: ${asset.name}`);
  await audit(actor.id, "DATA_OWNER_ASSIGNED", "DataAsset", assetId, { userId });
  return row;
}
export async function transfer(
  actor: { id: string; role: string },
  assetId: string,
  newOwnerId: string,
  now = new Date(),
) {
  if (!ASSIGNERS.includes(actor.role)) return fail(403, "Not allowed.");
  const cur = await prisma.dataOwnership.findFirst({
    where: { assetId, kind: "owner", endedAt: null },
  });
  if (cur?.userId === newOwnerId) return fail(409, "That person already owns it.");
  if (cur) await prisma.dataOwnership.update({ where: { id: cur.id }, data: { endedAt: now } });
  try {
    const r = await assign(actor, assetId, newOwnerId, now);
    if (cur)
      await notify(
        cur.userId,
        "Data ownership transferred",
        "You are no longer the owner of a dataset.",
      );
    return r;
  } catch (e) {
    if (cur) await prisma.dataOwnership.update({ where: { id: cur.id }, data: { endedAt: null } });
    throw e;
  }
}
export const unowned = async (actor: { role: string }) => {
  if (![...ASSIGNERS, "AUDITOR", "QA_OFFICER"].includes(actor.role))
    return fail(403, "Not allowed.");
  const [assets, owned] = await Promise.all([
    prisma.dataAsset.findMany({
      select: { id: true, name: true, classification: true },
      take: 1000,
    }),
    prisma.dataOwnership.findMany({
      where: { kind: "owner", endedAt: null },
      select: { assetId: true },
      take: 3000,
    }),
  ]);
  const set = new Set(owned.map((o) => o.assetId));
  return assets
    .filter((a) => !set.has(a.id))
    .sort(
      (a, b) =>
        (a.classification === "restricted" ? -1 : 1) - (b.classification === "restricted" ? -1 : 1),
    );
};
export const mine = async (userId: string) => {
  const os = await prisma.dataOwnership.findMany({ where: { userId, endedAt: null }, take: 200 });
  const as = await prisma.dataAsset.findMany({
    where: { id: { in: os.map((o) => o.assetId) } },
    take: 200,
  });
  return os.map((o) => ({ kind: o.kind, asset: as.find((a) => a.id === o.assetId)?.name }));
};
