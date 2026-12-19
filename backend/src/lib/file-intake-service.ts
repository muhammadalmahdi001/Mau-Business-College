// A36 FIL — the hooks the OLD upload, link and delete routes call. beforeUpload = quota (FIL006/007/008); afterUpload = metadata row (FIL010/020), scan (FIL005), duplicate notice (FIL018), retention stamp (FIL024), audit trail (FIL035); openLink = access gate (FIL026/027/034/035); removeFile = approval or recoverable deletion (FIL026/027).
import { prisma } from "./prisma.js";
import { enforceUpload } from "./file-quota-core.js";
import { metaOf } from "./file-core.js";
import { scanAsset } from "./malware-scan-service.js";
import { duplicatesOf } from "./duplicate-file-service.js";
import { applyRetention } from "./file-retention-service.js";
import { logFileAccess } from "./file-access-log-service.js";
import { defaultCategory } from "./a36-fil-rules.js";
import { removeFromDisk } from "./media-storage.js";
import { fileNeedsApproval, requestDeletion } from "./file-deletion-approval-service.js";
import { softDelete } from "./file-recovery-service.js";
import { startRetentionSweep, stopRetentionSweep } from "./file-retention-service.js";
import { startPurgeSweep, stopPurgeSweep } from "./file-recovery-service.js";
import { startIntegritySweep, stopIntegritySweep } from "./file-integrity-service.js";
export async function beforeUpload(userId: string, courseId: string | null, declaredBytes: number) {
  await enforceUpload(userId, courseId, Math.max(0, declaredBytes || 0));
}
/** Returns {blocked:true,message} when the scan quarantines the file — the caller must then delete the row and bytes and answer 422. */
export async function afterUpload(
  asset: { id: string; kind: string; ownerUserId: string; storageKey: string },
  context: "upload" | "assignment" | "evidence" | "lecture" | "exam" = "upload",
  ip?: string,
) {
  await metaOf(asset.id, { category: defaultCategory(asset.kind, context) });
  await logFileAccess(asset.id, asset.ownerUserId, "upload", true, null, ip);
  const scan = await scanAsset(asset.id, asset.ownerUserId).catch(
    (e) =>
      ({ verdict: "error", signature: null, detail: String((e as Error).message) }) as {
        verdict: string;
        signature: string | null;
        detail: string | null;
      },
  );
  if (scan.verdict === "infected") {
    await prisma.fileMeta.deleteMany({ where: { assetId: asset.id } });
    await prisma.mediaAsset.delete({ where: { id: asset.id } }).catch(() => undefined);
    await removeFromDisk(asset.storageKey);
    return {
      blocked: true as const,
      message: `The file was blocked by the virus scan (${scan.signature ?? "match"}).`,
      duplicates: 0,
    };
  }
  await applyRetention(asset.id).catch(() => undefined);
  const dups = await duplicatesOf(asset.id).catch(() => []);
  return {
    blocked: false as const,
    message: null,
    duplicates: dups.length,
    scanStatus: scan.verdict === "clean" ? "clean" : scan.verdict,
  };
}
/** Delete route: sensitive material waits for a second person; everything else goes to the 30-day bin. */
export async function removeFile(
  actor: { id: string; role: string },
  assetId: string,
  reason = "Deleted by owner",
) {
  if (await fileNeedsApproval(assetId)) {
    const r = await requestDeletion(
      actor,
      assetId,
      reason.length >= 10 ? reason : "Owner asked to delete this file.",
    );
    return { pending: true as const, requestId: r.id };
  }
  await softDelete(actor.id, assetId, reason);
  return { pending: false as const };
}
export function startFileSweeps() {
  return [startRetentionSweep(), startPurgeSweep(), startIntegritySweep()].filter(Boolean).length;
}
export function stopFileSweeps() {
  stopRetentionSweep();
  stopPurgeSweep();
  stopIntegritySweep();
}
