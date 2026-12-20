import { defineService, ensure, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
export interface TransferRecord {
  id: string;
  kind: "export" | "download";
  actorId: string;
  portfolioId: string;
  fileId?: string;
  exportId?: string;
  sha256?: string;
  bytes?: number;
  at: string;
  ip?: string;
  purpose?: string;
  recipient?: string;
}
type In =
  | {
      op: "record";
      kind: "export" | "download";
      portfolioId: string;
      fileId?: string;
      exportId?: string;
      sha256?: string;
      bytes?: number;
      ip?: string;
      purpose?: string;
      recipient?: string;
    }
  | {
      op: "list";
      portfolioId?: string;
      actorId?: string;
      kind?: "export" | "download";
      since?: string;
      limit?: number;
    }
  | { op: "anomalies"; windowHours?: number; maxPerActor?: number; maxBytesPerActor?: number };
/** Records every export and download (who, what, when, from where, how much) and finds unusual patterns: one actor pulling many files or lots of bytes in a window, or touching many learners. Records are append-only; there is no edit or delete operation. */
export default defineService<In, any>(
  {
    code: "POE-SEC-018",
    name: "Record exports and downloads",
    roles: [
      "system_admin",
      "institution_admin",
      "qa_officer",
      "registrar",
      "student",
      "internal_assessor",
      "internal_verifier",
      "external_verifier",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const priv = ctx.actor.roles.some((r) =>
      ["system_admin", "institution_admin", "qa_officer"].includes(r),
    );
    const col = "sec.transfers";
    if (i.op === "record") {
      const id = `T-${String(rt.store.nextSeq("transfer.seq")).padStart(8, "0")}`;
      const r: TransferRecord = {
        id,
        kind: i.kind,
        actorId: ctx.actor.id,
        portfolioId: i.portfolioId,
        fileId: i.fileId,
        exportId: i.exportId,
        sha256: i.sha256,
        bytes: i.bytes,
        at: ctx.now().toISOString(),
        ip: i.ip?.slice(0, 45),
        purpose: i.purpose?.slice(0, 200),
        recipient: i.recipient?.slice(0, 120),
      };
      rt.store.put(col, id, r);
      return { recorded: id };
    }
    ensure(
      priv || (i.op === "list" && i.actorId === ctx.actor.id),
      "you can only list your own transfers",
    );
    const rows = rt.store.list<TransferRecord>(col).map((x) => x.doc);
    if (i.op === "list")
      return {
        transfers: rows
          .filter(
            (r) =>
              (!i.portfolioId || r.portfolioId === i.portfolioId) &&
              (!i.actorId || r.actorId === i.actorId) &&
              (!i.kind || r.kind === i.kind) &&
              (!i.since || r.at >= i.since),
          )
          .sort((a, b) => b.at.localeCompare(a.at))
          .slice(0, Math.min(i.limit ?? 200, 1000)),
      };
    const since = new Date(ctx.now().getTime() - (i.windowHours ?? 24) * 3600_000).toISOString();
    const by = new Map<string, TransferRecord[]>();
    for (const r of rows.filter((x) => x.at >= since))
      (by.get(r.actorId) ?? by.set(r.actorId, []).get(r.actorId)!).push(r);
    const maxN = i.maxPerActor ?? 50;
    const maxB = i.maxBytesPerActor ?? 1024 ** 3;
    const flagged = [...by]
      .map(([actorId, rs]) => ({
        actorId,
        count: rs.length,
        bytes: rs.reduce((n, r) => n + (r.bytes ?? 0), 0),
        portfolios: new Set(rs.map((r) => r.portfolioId)).size,
      }))
      .filter((a) => a.count > maxN || a.bytes > maxB || a.portfolios > 20)
      .sort((a, b) => b.count - a.count);
    if (flagged.length)
      rt.bus.publish("security.bulk_transfer", { actors: flagged.map((f) => f.actorId) });
    return { flagged };
  },
);
