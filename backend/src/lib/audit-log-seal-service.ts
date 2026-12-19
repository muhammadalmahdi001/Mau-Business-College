// A35 SEC026 — audit-log tamper resistance: every hour the audit entries written since the last seal (once a minute old, so nothing is still arriving) are sealed into a SHA-256 chain — each seal covers its block of entries plus the previous seal's hash. Verification re-reads the entries and says which seal broke and how: entries deleted, added into a sealed period, changed, or a seal replaced. The log itself is never edited; sealing only adds rows.
import { prisma } from "./prisma.js";
import {
  GENESIS,
  SEAL_SETTLE_MS,
  orderRows,
  sealHash,
  verifyChain,
  type AuditRow,
} from "./a35-sec-rules.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
const READ = ["ICT_ADMIN", "SUPER_ADMIN", "PRINCIPAL", "AUDITOR"];
const toRow = (r: {
  id: string;
  userId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: unknown;
  createdAt: Date;
}): AuditRow => r;
export async function sealNow(now = new Date()) {
  const last = await prisma.auditSeal.findFirst({ orderBy: { seq: "desc" } });
  const upTo = new Date(now.getTime() - SEAL_SETTLE_MS);
  const rows = orderRows(
    (
      await prisma.auditLog.findMany({
        where: { createdAt: { lte: upTo, ...(last ? { gt: last.toAt } : {}) } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 50_000,
      })
    ).map(toRow),
  );
  if (!rows.length) return { sealed: 0, seq: last?.seq ?? 0 };
  const seq = (last?.seq ?? 0) + 1;
  const prev = last?.hash ?? GENESIS;
  const hash = sealHash(prev, rows);
  try {
    await prisma.auditSeal.create({
      data: {
        seq,
        fromAt: rows[0].createdAt,
        toAt: rows[rows.length - 1].createdAt,
        count: rows.length,
        firstId: rows[0].id,
        lastId: rows[rows.length - 1].id,
        prevHash: prev,
        hash,
      },
    });
  } catch {
    return { sealed: 0, seq: last?.seq ?? 0 };
  } // another process sealed first
  return { sealed: rows.length, seq, hash };
}
export async function verifyAuditChain(actor: Actor, opts: { last?: number } = {}) {
  if (!READ.includes(actor.role)) fail(403, "You can't verify the audit log.");
  const seals = await prisma.auditSeal.findMany({
    orderBy: { seq: "desc" },
    take: Math.min(500, opts.last ?? 200),
  });
  if (!seals.length)
    return { ok: true, checked: 0, verdicts: [], firstBroken: null, note: "Nothing sealed yet." };
  seals.sort((a, b) => a.seq - b.seq);
  const before = await prisma.auditSeal.findFirst({
    where: { seq: { lt: seals[0].seq } },
    orderBy: { seq: "desc" },
  }); // a tail check trusts the seal just before it as its anchor
  const fresh = new Map<number, AuditRow[]>();
  let lower: Date | null = before?.toAt ?? null;
  for (const s of seals) {
    fresh.set(
      s.seq,
      (
        await prisma.auditLog.findMany({
          where: { createdAt: { lte: s.toAt, ...(lower ? { gt: lower } : {}) } },
          take: 60_000,
        })
      ).map(toRow),
    );
    lower = s.toAt;
  }
  const anchored = verifyChain(
    seals.map((s) => ({ seq: s.seq, count: s.count, prevHash: s.prevHash, hash: s.hash })),
    fresh,
    before?.hash ?? GENESIS,
  );
  await audit(actor.id, "AUDIT_CHAIN_VERIFIED", "AuditSeal", "chain", {
    ok: anchored.ok,
    checked: seals.length,
    firstBroken: anchored.firstBroken,
  });
  return { ...anchored, checked: seals.length };
}
export async function sealStatus(actor: Actor) {
  if (!READ.includes(actor.role)) fail(403, "You can't see this.");
  const [n, last] = await Promise.all([
    prisma.auditSeal.count(),
    prisma.auditSeal.findFirst({ orderBy: { seq: "desc" } }),
  ]);
  const unsealed = await prisma.auditLog.count({
    where: last ? { createdAt: { gt: last.toAt } } : {},
  });
  return {
    seals: n,
    lastSeq: last?.seq ?? 0,
    lastSealedAt: last?.createdAt ?? null,
    lastHash: last?.hash ?? null,
    unsealedEntries: unsealed,
  };
}
export async function sealNowManual(actor: Actor) {
  if (!["ICT_ADMIN", "SUPER_ADMIN"].includes(actor.role))
    fail(403, "Only an administrator can seal now.");
  return sealNow();
}
let timer: NodeJS.Timeout | null = null;
export function startAuditSealSweep(): boolean {
  if (timer || process.env.AUDIT_SEAL_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sealNow().catch((e) => console.error("[audit-seal]", e)),
    3_600_000,
  );
  timer.unref?.();
  return true;
}
export function stopAuditSealSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
