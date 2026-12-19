// A36 FIL032 — file integrity checks. Re-hashes the stored bytes (streaming) and compares with the checksum recorded at upload; a mismatch or missing file is recorded and the ICT office is alerted once. A background sweep walks the least-recently checked files.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import { integrityVerdict, integrityBatch } from "./a36-fil-rules.js";
import { resolveStoragePath } from "./media-storage.js";
import { assetOf, FILE_ADMIN, FILE_OVERSIGHT, type Actor } from "./file-core.js";
const hashFile = (abs: string) =>
  new Promise<string | null>((resolve) => {
    const h = createHash("sha256");
    const s = createReadStream(abs);
    s.on("error", () => resolve(null));
    s.on("data", (c) => h.update(c));
    s.on("end", () => resolve(h.digest("hex")));
  });
export async function checkIntegrity(assetId: string) {
  const a = await assetOf(assetId);
  const abs = resolveStoragePath(a.storageKey);
  const actual = abs ? await hashFile(abs) : null;
  if (!abs)
    return {
      assetId,
      ok: true,
      detail: "Stored off-site; can't be re-hashed here.",
      skipped: true,
    };
  const v = integrityVerdict(a.sha256, actual);
  if (!a.sha256 && actual)
    await prisma.mediaAsset.update({ where: { id: assetId }, data: { sha256: actual } });
  const prev = await prisma.fileIntegrityCheck.findFirst({
    where: { assetId },
    orderBy: { checkedAt: "desc" },
  });
  await prisma.fileIntegrityCheck.create({
    data: {
      assetId,
      expectedSha: a.sha256 ?? actual ?? "",
      actualSha: actual,
      ok: v.ok,
      detail: v.detail,
    },
  });
  if (!v.ok && (!prev || prev.ok)) {
    await audit(null, "FILE_INTEGRITY_FAILED", "MediaAsset", assetId, { detail: v.detail });
    for (const id of await activeUsersWithRole("ICT_ADMIN", 5))
      await notify(id, "File integrity problem", `"${a.originalName}" (${assetId}): ${v.detail}`);
  }
  return { assetId, ok: v.ok, detail: v.detail, skipped: false };
}
export async function integritySweep(limit = 50) {
  const checked = await prisma.fileIntegrityCheck.findMany({
    orderBy: { checkedAt: "desc" },
    distinct: ["assetId"],
    select: { assetId: true },
    take: 5000,
  });
  const seen = new Set(checked.map((c) => c.assetId));
  const fresh = await prisma.mediaAsset.findMany({
    where: { id: { notIn: [...seen].slice(0, 5000) } },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: integrityBatch(limit),
  });
  const ids = fresh.map((f) => f.id);
  if (ids.length < limit) {
    const oldest = await prisma.fileIntegrityCheck.findMany({
      orderBy: { checkedAt: "asc" },
      distinct: ["assetId"],
      select: { assetId: true },
      take: limit - ids.length,
    });
    ids.push(...oldest.map((o) => o.assetId).filter((i) => !ids.includes(i)));
  }
  let ok = 0,
    bad = 0;
  for (const id of ids) {
    try {
      const r = await checkIntegrity(id);
      r.ok ? ok++ : bad++;
    } catch {
      /* asset deleted meanwhile */
    }
  }
  return { checked: ok + bad, ok, failed: bad };
}
export async function integrityReport(actor: Actor) {
  if (!FILE_OVERSIGHT.includes(actor.role))
    return fail(403, "Only oversight staff can read the integrity report.");
  return prisma.fileIntegrityCheck.findMany({
    where: { ok: false },
    orderBy: { checkedAt: "desc" },
    take: 100,
  });
}
export async function runIntegrity(actor: Actor, limit: number) {
  if (!FILE_ADMIN.includes(actor.role))
    return fail(403, "Only the ICT office can start an integrity run.");
  return integritySweep(limit);
}
let timer: NodeJS.Timeout | null = null;
export function startIntegritySweep(): boolean {
  if (timer || process.env.FILE_INTEGRITY_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void integritySweep(50).catch((e) => console.error("[file-integrity]", e)),
    6 * 3_600_000,
  );
  timer.unref?.();
  return true;
}
export function stopIntegritySweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
