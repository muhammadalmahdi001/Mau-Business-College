import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { canonical, sha256 } from '../core/util.js';
export default {
  id: 'audit-verify',
  order: 3,
  codes: {
    'LC-304': ['B', 'Independent integrity verification (also runnable offline via tools/verify-ledger.js)'],
    'LC-305': ['B', 'Audit verification report'],
    'LC-306': ['B', 'Detects missing sequence, altered hashes, broken chain, invalid signatures'],
    'LC-307': ['B', 'Failed verification findings preserved'],
    'LC-292': ['B', 'Verification results recorded in the ledger'],
    'LC-502': ['B', 'Audit-integrity status for admins'],
    'LC-439': ['B', 'Tamper-evident audit verification summary'],
  },
  init(ctx) {
    function verify() {
      const findings = [];
      const evs = ctx.audit.read();
      let prev = '0'.repeat(64);
      evs.forEach((e, i) => {
        if (e.seq !== i + 1) findings.push({ kind: 'sequence_gap', at: i + 1, found: e.seq });
        if (e.prevHash !== prev) findings.push({ kind: 'broken_chain', seq: e.seq });
        const { hash, ...rest } = e;
        if (sha256(canonical(rest)) !== hash) findings.push({ kind: 'altered_hash', seq: e.seq });
        prev = e.hash;
      });
      const reg = ctx.checkpoints.registry();
      let cps = 0;
      for (const cp of ctx.checkpoints.read()) {
        cps++;
        const { sig, ...body } = cp;
        const k = reg.keys.find(x => x.id === cp.keyId);
        if (!k) {
          findings.push({ kind: 'unknown_key', seq: cp.seq });
          continue;
        }
        if (
          !crypto.verify(
            null,
            Buffer.from(canonical(body)),
            crypto.createPublicKey(k.publicPem),
            Buffer.from(sig, 'base64'),
          )
        )
          findings.push({ kind: 'invalid_signature', seq: cp.seq });
        const ev = evs[cp.seq - 1];
        if (!ev || ev.hash !== cp.hash) findings.push({ kind: 'checkpoint_mismatch', seq: cp.seq });
      }
      return {
        ok: findings.length === 0,
        events: evs.length,
        checkpoints: cps,
        findings,
        verifiedAt: Date.now(),
        note: 'Detects tampering of the ledger relative to signed checkpoints; does not prove completeness after the last checkpoint.',
      };
    }
    ctx.auditVerify = verify;
    let last = null;
    ctx.route('GET', '/api/v1/audit/verify', { need: 'auditor' }, r => {
      const rep = verify();
      last = rep;
      if (!rep.ok) fs.appendFileSync(path.join(ctx.audit.dir, 'findings.jsonl'), JSON.stringify(rep) + '\n');
      ctx.log.audit(r, 'audit.verify', { ok: rep.ok, findings: rep.findings.length, events: rep.events });
      return rep;
    });
    ctx.route('GET', '/api/v1/audit/status', { need: 'any', roles: ['admin', 'auditor'] }, () => ({
      last: last && { ok: last.ok, verifiedAt: last.verifiedAt, findings: last.findings.length },
      tip: ctx.audit.tip(),
    }));
    ctx.route('GET', '/api/v1/audit/events', { need: 'auditor' }, r => {
      const n = Math.min(+r.query.limit || 100, 500);
      const a = ctx.audit.read();
      return { events: a.slice(-n).reverse() };
    });
  },
};
