import { createHmac } from "node:crypto";
import { conflict, defineService, ensure, needRt } from "../../core/service";
import { GENESIS, linkHash, type ChainLink } from "../../core/chain";
import { C } from "../../runtime/collections";
/**
 * Keeps ordinary users from rewriting history. Hash links already reveal edits in the middle; they cannot reveal TRUNCATION (cutting the end) or a rebuilt chain.
 * `checkpoint` stores a signed head (seq + hash, HMAC with a derived key) in a separate collection; `verify` replays the chain, compares with every checkpoint
 * (head must still exist with the same hash, never go backwards) and reports exactly where it fails. `attempt_rewrite` is always refused and audited.
 */
type In = { op: "checkpoint" } | { op: "verify" } | { op: "attempt_rewrite"; seq: number };
export default defineService<In, any>(
  {
    code: "POE-AUD-018",
    name: "Prevent ordinary users from rewriting historical audit entries",
    roles: [
      "system_admin",
      "institution_admin",
      "auditor",
      "qa_officer",
      "registrar",
      "student",
      "trainer",
      "internal_assessor",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const key = Buffer.from(rt.keys.derive("audit-checkpoint")).toString("hex");
    const sign = (seq: number, hash: string, at: string) =>
      createHmac("sha256", key).update(`${seq}|${hash}|${at}`).digest("hex");
    const chain = () =>
      rt.store
        .list<ChainLink>(C.audit, (d: any) => typeof d.seq === "number" && "payload" in d)
        .map((x) => x.doc)
        .sort((a, b) => a.seq - b.seq);
    if (i.op === "attempt_rewrite") {
      rt.audit({
        actor: ctx.actor.id,
        action: "audit.rewrite_refused",
        entity: "audit",
        entityId: String(i.seq),
      });
      throw conflict("audit entries are append-only and cannot be changed or removed");
    }
    ensure(
      ctx.actor.roles.some((r) =>
        ["system_admin", "institution_admin", "auditor", "qa_officer"].includes(r),
      ),
      "only administrators and auditors run audit checks",
    );
    const links = chain();
    if (i.op === "checkpoint") {
      const head = links[links.length - 1];
      ensure(!!head, "the audit log is empty");
      const at = ctx.now().toISOString();
      const id = String(head.seq).padStart(10, "0");
      rt.store.put("audit.checkpoints", id, {
        seq: head.seq,
        hash: head.hash,
        at,
        sig: sign(head.seq, head.hash, at),
        by: ctx.actor.id,
      });
      return { checkpoint: { seq: head.seq, hash: head.hash, at } };
    }
    const problems: Array<{ seq?: number; problem: string }> = [];
    let prev = GENESIS;
    let prevAt = "";
    links.forEach((l, k) => {
      if (l.seq !== k + 1) problems.push({ seq: l.seq, problem: "sequence gap or reorder" });
      if (l.prevHash !== prev) problems.push({ seq: l.seq, problem: "previous-hash mismatch" });
      if (l.hash !== linkHash(l.seq, l.at, l.prevHash, l.payload))
        problems.push({ seq: l.seq, problem: "content does not match its hash" });
      if (prevAt && l.at < prevAt)
        problems.push({ seq: l.seq, problem: "timestamp goes backwards" });
      prev = l.hash;
      prevAt = l.at;
    });
    const cps = rt.store
      .list<{ seq: number; hash: string; at: string; sig: string }>("audit.checkpoints")
      .map((x) => x.doc)
      .sort((a, b) => a.seq - b.seq);
    for (const c of cps) {
      if (c.sig !== sign(c.seq, c.hash, c.at))
        problems.push({
          seq: c.seq,
          problem: "checkpoint signature invalid (checkpoint was altered)",
        });
      const l = links.find((x) => x.seq === c.seq);
      if (!l)
        problems.push({
          seq: c.seq,
          problem: "entries up to a signed checkpoint are missing (log truncated)",
        });
      else if (l.hash !== c.hash)
        problems.push({
          seq: c.seq,
          problem: "entry differs from what was signed at the checkpoint (history rewritten)",
        });
    }
    return {
      intact: !problems.length,
      entries: links.length,
      checkpoints: cps.length,
      headSeq: links[links.length - 1]?.seq ?? 0,
      problems,
    };
  },
);
