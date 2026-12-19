// Hash-chained, append-only audit log for everything the integration layer does (logins, provisioning, events, denials).
// Each row stores sha256(prev_hash | ts | actor | action | target | detail); `verify()` re-walks the chain.
import { sha256 } from "../../shared/utilities/sig.mjs";
const GENESIS = "0".repeat(64);
export class Audit {
  constructor(store) {
    this.s = store;
  }
  record(actor, action, target = null, detail = null) {
    const ts = new Date().toISOString(),
      d = detail === null ? null : JSON.stringify(detail);
    return this.s.tx(() => {
      const prev =
        this.s.get("SELECT hash FROM audit_log ORDER BY seq DESC LIMIT 1")?.hash || GENESIS;
      const hash = sha256([prev, ts, actor, action, target ?? "", d ?? ""].join("|"));
      this.s.run(
        "INSERT INTO audit_log(ts,actor,action,target,detail,prev_hash,hash) VALUES (?,?,?,?,?,?,?)",
        ts,
        actor,
        action,
        target,
        d,
        prev,
        hash,
      );
      return hash;
    });
  }
  list({ after = 0, limit = 100, action } = {}) {
    return this.s.all(
      `SELECT seq,ts,actor,action,target,detail,hash FROM audit_log WHERE seq>? ${action ? "AND action=?" : ""} ORDER BY seq LIMIT ?`,
      ...[after, ...(action ? [action] : []), Math.min(500, limit)],
    );
  }
  verify() {
    let prev = GENESIS,
      n = 0;
    for (const r of this.s.all("SELECT * FROM audit_log ORDER BY seq")) {
      const h = sha256([prev, r.ts, r.actor, r.action, r.target ?? "", r.detail ?? ""].join("|"));
      if (r.prev_hash !== prev || r.hash !== h) return { ok: false, brokenAt: r.seq, checked: n };
      prev = r.hash;
      n++;
    }
    return { ok: true, checked: n };
  }
}
