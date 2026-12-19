// A36 FIL024 — retention policies. A policy says how long files of a category are kept and what then happens (archive, or delete — sensitive files go through the approval step, never straight to the bin). New uploads get their retain-until date from the matching policy; a daily sweep acts on files whose time has come; a file under retention can't be erased early.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  policyProblem,
  policyFor,
  retainUntilFor,
  retentionDue,
  type Policy,
} from "./a36-fil-rules.js";
import { FILE_ADMIN, type Actor } from "./file-core.js";
import { archiveFile } from "./file-archival-service.js";
import { softDelete } from "./file-recovery-service.js";
import { requestDeletion } from "./file-deletion-approval-service.js";
const ADMINS = [...FILE_ADMIN, "REGISTRAR", "PRINCIPAL", "QA_OFFICER"];
export async function savePolicy(
  actor: Actor,
  p: {
    key: string;
    label: string;
    category?: string | null;
    retainDays: number;
    action: string;
    active?: boolean;
  },
) {
  if (!ADMINS.includes(actor.role))
    return fail(403, "Only administrators can set retention policies.");
  const bad = policyProblem(p);
  if (bad) return fail(400, bad);
  const data = {
    label: p.label.slice(0, 120),
    category: p.category ?? null,
    retainDays: p.retainDays,
    action: p.action,
    active: p.active ?? true,
    updatedById: actor.id,
    updatedAt: new Date(),
  };
  const row = await prisma.fileRetentionPolicy.upsert({
    where: { key: p.key },
    create: { key: p.key, ...data },
    update: data,
  });
  await audit(actor.id, "FILE_RETENTION_POLICY_SAVED", "FileRetentionPolicy", row.id, {
    key: p.key,
    days: p.retainDays,
  });
  return row;
}
export const listPolicies = () =>
  prisma.fileRetentionPolicy.findMany({ orderBy: { key: "asc" }, take: 100 });
export async function removePolicy(actor: Actor, key: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.fileRetentionPolicy.deleteMany({ where: { key } });
  await audit(actor.id, "FILE_RETENTION_POLICY_REMOVED", "FileRetentionPolicy", key);
  return { removed: r.count };
}
const policies = async (): Promise<Policy[]> =>
  (await prisma.fileRetentionPolicy.findMany({ where: { active: true }, take: 100 })).map((p) => ({
    key: p.key,
    category: p.category,
    retainDays: p.retainDays,
    action: p.action,
    active: p.active,
  }));
/** Stamp a file with its retention (called after upload and when the category changes). */
export async function applyRetention(assetId: string) {
  const m = await prisma.fileMeta.findUnique({ where: { assetId } });
  const a = await prisma.mediaAsset.findUnique({
    where: { id: assetId },
    select: { createdAt: true },
  });
  if (!m || !a) return null;
  const p = policyFor(await policies(), m.category, m.retentionKey);
  if (!p) return null;
  return prisma.fileMeta.update({
    where: { assetId },
    data: {
      retentionKey: p.key,
      retainUntil: retainUntilFor(a.createdAt, p.retainDays),
      updatedAt: new Date(),
    },
  });
}
export async function retentionSweep(now = new Date()) {
  const ps = await policies();
  const byKey = new Map(ps.map((p) => [p.key, p]));
  const due = await prisma.fileMeta.findMany({
    where: { retainUntil: { lte: now }, deletedAt: null, retentionKey: { not: null } },
    take: 200,
  });
  const out = { archived: 0, deleted: 0, requested: 0 };
  for (const m of due) {
    const act = retentionDue(
      {
        retainUntil: m.retainUntil,
        retentionAction: byKey.get(m.retentionKey!)?.action ?? null,
        archivedAt: m.archivedAt,
        deletedAt: m.deletedAt,
        sensitivity: m.sensitivity,
      },
      now,
    );
    try {
      if (act === "archive") {
        await archiveFile({ id: "system", role: "SUPER_ADMIN" }, m.assetId, "Retention policy");
        out.archived++;
      } else if (act === "delete") {
        await softDelete(null, m.assetId, "Retention policy");
        out.deleted++;
      } else if (act === "request_delete") {
        if (
          !(await prisma.fileDeletionRequest.findFirst({
            where: { assetId: m.assetId, status: "pending" },
          }))
        ) {
          await requestDeletion(
            { id: "system", role: "SUPER_ADMIN" },
            m.assetId,
            "Retention period ended (automatic request)",
            true,
          );
          out.requested++;
        }
      }
    } catch (e) {
      console.error("[retention]", m.assetId, (e as Error).message);
    }
  }
  return out;
}
let timer: NodeJS.Timeout | null = null;
export function startRetentionSweep(): boolean {
  if (timer || process.env.FILE_RETENTION_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void retentionSweep().catch((e) => console.error("[retention-sweep]", e)),
    3_600_000,
  );
  timer.unref?.();
  return true;
}
export function stopRetentionSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
