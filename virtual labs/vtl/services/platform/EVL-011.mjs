import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../../core/store.mjs";
export default svc({
  id: "EVL-011",
  lab: "EVLAB",
  title: "Audit-trail integrity verification & tamper demo",
  summary:
    "Verifies the platform's hash-chained audit log, shows the latest entries, and runs a safe demonstration that edits a COPY of the log to prove tampering is detected at the exact entry.",
  actor: "trainer",
  fields: [f("action", "text", "verify", "verify | tamper-demo | tail"), f("tail", "number", 8)],
  run(i, ctx) {
    forbid(["trainer", "admin"].includes(ctx.user.role), "Trainer/admin only");
    if (i.action === "tail") return { entries: ctx.store.auditTail(i.tail) };
    if (i.action === "verify")
      return {
        ...ctx.store.verifyAudit(),
        tail: ctx.store
          .auditTail(3)
          .map((e) => ({ seq: e.seq, ts: e.ts, actor: e.actor, action: e.action, ref: e.ref })),
      };
    need(i.action === "tamper-demo", "action must be verify, tamper-demo or tail");
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-audit-")),
      s = new Store(d);
    for (let k = 1; k <= 5; k++) s.audit("demo", "demo.action", `item-${k}`, { n: k });
    const before = s.verifyAudit(),
      L = fs.readFileSync(s.auditFile, "utf8").trim().split("\n"),
      e = JSON.parse(L[2]);
    e.detail.n = 999;
    L[2] = JSON.stringify(e);
    fs.writeFileSync(s.auditFile, L.join("\n") + "\n");
    const after = s.verifyAudit();
    fs.rmSync(d, { recursive: true, force: true });
    return {
      demoLogBefore: before,
      edited: "entry 3 detail.n changed from 3 to 999 (on a temporary copy)",
      demoLogAfter: after,
      lesson:
        "Each entry hashes the previous hash: any edit breaks verification from that entry onward.",
    };
  },
});
