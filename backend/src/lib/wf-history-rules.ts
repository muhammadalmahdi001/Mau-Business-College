// B2 WFL-010 — tamper-evident decision history. Pure: hashing and verification only.
import { createHash } from "node:crypto";

export type HistoryRow = {
  id?: string;
  seq: number;
  instanceId: string;
  stageOrder: number;
  action: string;
  actedById: string;
  comment: string | null;
  actedAt: Date | string;
  onBehalfOfId: string | null;
  hash: string | null;
  prevHash: string | null;
};

export function hashAction(
  row: Omit<HistoryRow, "hash" | "prevHash" | "id">,
  prevHash: string | null,
): string {
  const iso =
    row.actedAt instanceof Date ? row.actedAt.toISOString() : new Date(row.actedAt).toISOString();
  const payload = [
    row.seq,
    row.instanceId,
    row.stageOrder,
    row.action,
    row.actedById,
    row.comment ?? "",
    iso,
    row.onBehalfOfId ?? "",
    prevHash ?? "",
  ].join("|");
  return createHash("sha256").update(payload).digest("hex");
}

export type ChainReport = {
  ok: boolean;
  total: number;
  sealed: number;
  legacy: number;
  brokenAtSeq?: number;
  reason?: string;
};

/** Rows written before B2 have no hash ("legacy"); they are reported but not treated as tampering. */
export function verifyChain(rowsIn: HistoryRow[]): ChainReport {
  const rows = [...rowsIn].sort(
    (a, b) => a.seq - b.seq || new Date(a.actedAt).getTime() - new Date(b.actedAt).getTime(),
  );
  const legacy = rows.filter((r) => !r.hash).length;
  const sealedRows = rows.filter((r) => r.hash);
  let prev: string | null = null;
  let expectedSeq = sealedRows.length ? sealedRows[0].seq : 0;
  for (const r of sealedRows) {
    if (r.seq !== expectedSeq)
      return {
        ok: false,
        total: rows.length,
        sealed: sealedRows.length,
        legacy,
        brokenAtSeq: r.seq,
        reason: `A history row is missing before step ${r.seq}.`,
      };
    if ((r.prevHash ?? null) !== prev)
      return {
        ok: false,
        total: rows.length,
        sealed: sealedRows.length,
        legacy,
        brokenAtSeq: r.seq,
        reason: `Step ${r.seq} does not follow the previous step.`,
      };
    const again = hashAction(r, r.prevHash);
    if (again !== r.hash)
      return {
        ok: false,
        total: rows.length,
        sealed: sealedRows.length,
        legacy,
        brokenAtSeq: r.seq,
        reason: `Step ${r.seq} was changed after it was recorded.`,
      };
    prev = r.hash;
    expectedSeq += 1;
  }
  return { ok: true, total: rows.length, sealed: sealedRows.length, legacy };
}
