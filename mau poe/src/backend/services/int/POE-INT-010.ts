import { createHash } from "node:crypto";
import { defineService, ensure, needRt, PoeError } from "../../core/service";
import { C } from "../../runtime/collections";
import { callIntegration } from "../../runtime/integration";
import type { ChainLink } from "../../core/chain";
/** Forwards the local hash-chained audit log to the host portal's audit infrastructure in ordered batches, with a saved cursor. Each batch carries the hash of its last entry; the receiver's acknowledgement must echo that hash, otherwise the cursor does not move and the batch is resent. Local entries are never deleted or altered by forwarding. Verified only against a mock audit endpoint. */
export default defineService<
  { batchSize?: number; maxBatches?: number },
  { forwarded: number; cursor: number; batches: number; behind: number }
>(
  {
    code: "POE-INT-010",
    name: "Integrate with the existing audit infrastructure",
    roles: ["system_admin", "institution_admin", "auditor"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const st = rt.store.get<{ cursor: number; lastHash: string | null }>(
      "integration.audit_forward",
      "state",
    ) ?? { cursor: 0, lastHash: null };
    const size = Math.min(i.batchSize ?? 200, 1000);
    let cursor = st.cursor;
    let lastHash = st.lastHash;
    let sent = 0;
    let batches = 0;
    const links = rt.store
      .list<ChainLink<any>>(C.audit, (d: any) => typeof d.seq === "number" && "payload" in d)
      .map((x) => x.doc)
      .sort((a, b) => a.seq - b.seq);
    for (let b = 0; b < (i.maxBatches ?? 20); b++) {
      const batch = links.filter((l) => l.seq > cursor).slice(0, size);
      if (!batch.length) break;
      const tail = batch[batch.length - 1];
      const batchSha = createHash("sha256")
        .update(batch.map((l) => l.hash).join(""))
        .digest("hex");
      const r = await callIntegration<{ ackHash?: string; ackSeq?: number }>(rt, "audit", {
        method: "POST",
        path: "entries",
        idempotencyKey: `audit:${batch[0].seq}-${tail.seq}:${batchSha.slice(0, 16)}`,
        body: {
          source: "poe",
          fromSeq: batch[0].seq,
          toSeq: tail.seq,
          previousHash: lastHash,
          batchSha256: batchSha,
          entries: batch.map((l) => ({
            seq: l.seq,
            at: l.at,
            prevHash: l.prevHash,
            hash: l.hash,
            ...l.payload,
          })),
        },
      });
      if (!r.ok) throw new PoeError("AUDIT_FORWARD_FAILED", `host audit service: ${r.error}`, 502);
      ensure(
        r.body?.ackHash === tail.hash,
        "the host acknowledged a different hash than the one sent; not advancing",
      );
      cursor = tail.seq;
      lastHash = tail.hash;
      sent += batch.length;
      batches++;
      rt.store.put("integration.audit_forward", "state", {
        cursor,
        lastHash,
        at: ctx.now().toISOString(),
      });
    }
    return { forwarded: sent, cursor, batches, behind: links.filter((l) => l.seq > cursor).length };
  },
);
