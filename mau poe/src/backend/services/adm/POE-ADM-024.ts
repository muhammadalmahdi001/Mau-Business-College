import { createHash } from "node:crypto";
import { GENESIS, linkHash, type ChainLink } from "../../core/chain";
import { defineService, ensure, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
/** Administrative audit export: filters the hash-chained audit log (actor, action prefix, entity, date range), verifies the chain over the exported range, redacts configured keys from `data`, and signs the export with a SHA-256 over the rows so the recipient can tell if it was edited. Exporting is itself audited. */
export default defineService<
  {
    from?: string;
    to?: string;
    actor?: string;
    actionPrefix?: string;
    entity?: string;
    entityId?: string;
    redactKeys?: string[];
    limit?: number;
  },
  {
    rows: any[];
    count: number;
    chainIntact: boolean;
    brokenAtSeq?: number;
    sha256: string;
    truncated: boolean;
  }
>(
  {
    code: "POE-ADM-024",
    name: "Support administrative audit exports",
    roles: ["institution_admin", "system_admin", "qa_officer"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const all = rt.store
      .list<ChainLink<any>>(
        C.audit,
        (d) => typeof (d as any).seq === "number" && "payload" in (d as any),
      )
      .map((x) => x.doc)
      .sort((a, b) => a.seq - b.seq);
    ensure(!i.from || !i.to || i.from <= i.to, "from must not be after to");
    let intact = true;
    let broken: number | undefined;
    let prev = GENESIS;
    for (const r of all) {
      if (r.prevHash !== prev || r.hash !== linkHash(r.seq, r.at, r.prevHash, r.payload)) {
        intact = false;
        broken = r.seq;
        break;
      }
      prev = r.hash;
    }
    const red = new Set(
      (i.redactKeys ?? ["password", "token", "secret", "otp"]).map((k) => k.toLowerCase()),
    );
    const scrub = (v: any): any =>
      v && typeof v === "object"
        ? Array.isArray(v)
          ? v.map(scrub)
          : Object.fromEntries(
              Object.entries(v).map(([k, x]) => [
                k,
                red.has(k.toLowerCase()) ? "[redacted]" : scrub(x),
              ]),
            )
        : v;
    let rows: any[] = all
      .map((l) => ({ seq: l.seq, at: l.at, hash: l.hash, ...l.payload }))
      .filter(
        (r) =>
          (!i.from || r.at >= i.from) &&
          (!i.to || r.at <= i.to) &&
          (!i.actor || r.actor === i.actor) &&
          (!i.actionPrefix || String(r.action).startsWith(i.actionPrefix)) &&
          (!i.entity || r.entity === i.entity) &&
          (!i.entityId || r.entityId === i.entityId),
      );
    const lim = Math.min(i.limit ?? 5000, 20000);
    const truncated = rows.length > lim;
    rows = rows.slice(0, lim).map((r) => ({ ...r, data: scrub(r.data) }));
    const sha = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
    rt.audit({
      actor: ctx.actor.id,
      action: "audit.exported",
      entity: "audit",
      entityId: "export",
      data: { count: rows.length, sha256: sha },
    });
    return {
      rows,
      count: rows.length,
      chainIntact: intact,
      brokenAtSeq: broken,
      sha256: sha,
      truncated,
    };
  },
);
