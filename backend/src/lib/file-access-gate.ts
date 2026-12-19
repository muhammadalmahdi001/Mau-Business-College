// A36 FIL026/027/034/035/005 — the single access decision every file-opening path asks: is it in the recovery bin, quarantined, exam-restricted, or outside the person's rights? Each decision is written to the file-access log.
import { prisma } from "./prisma.js";
import { blocksUse, isRestricted } from "./a36-fil-rules.js";
import { mayView, FILE_ADMIN, type Actor } from "./file-core.js";
import { examDecision } from "./exam-file-storage-service.js";
import { logFileAccess } from "./file-access-log-service.js";
export type AccessDecision = { allowed: boolean; reason: string | null };
export async function checkFileAccess(
  actor: Actor,
  a: { id: string; ownerUserId: string; courseId: string | null },
  action: "view" | "download",
  ip?: string,
): Promise<AccessDecision> {
  const m = await prisma.fileMeta.findUnique({ where: { assetId: a.id } });
  const refuse = async (reason: string): Promise<AccessDecision> => {
    await logFileAccess(a.id, actor.id, "deny", false, `${action}: ${reason}`, ip);
    return { allowed: false, reason };
  };
  if (m?.deletedAt) return refuse("This file is in the recovery bin.");
  if (m && blocksUse(m.scanStatus) && !FILE_ADMIN.includes(actor.role))
    return refuse("This file was blocked by the virus scan.");
  if (
    m &&
    m.scanStatus === "suspicious" &&
    a.ownerUserId !== actor.id &&
    !FILE_ADMIN.includes(actor.role)
  )
    return refuse("This file is awaiting a security check.");
  if (m && isRestricted(m.sensitivity, m.category)) {
    const d = await examDecision(actor, a);
    if (!d.allowed) return refuse(d.reason ?? "Restricted examination file.");
  } else if (!(await mayView(actor, a))) return refuse("You don't have access to that file.");
  await logFileAccess(a.id, actor.id, action, true, null, ip);
  return { allowed: true, reason: null };
}
/** Token-served bytes: no user is known, so only the status checks apply (the person already passed checkFileAccess when the link was minted). */
export async function servableByToken(assetId: string): Promise<AccessDecision> {
  const m = await prisma.fileMeta.findUnique({ where: { assetId } });
  if (m?.deletedAt) return { allowed: false, reason: "This file is in the recovery bin." };
  if (m && blocksUse(m.scanStatus))
    return { allowed: false, reason: "This file was blocked by the virus scan." };
  return { allowed: true, reason: null };
}
