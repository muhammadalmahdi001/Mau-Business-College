// B12-006 (LC-316, LC-544): link to the separate audit service process (tools/audit-service.js). When "external signer" is on, this application stops signing checkpoints itself (it never needs the signing key); the audit service verifies the chain and signs. This page shows what that process last reported and raises an alert if it goes quiet or reports tampering.
import fs from 'node:fs';
import path from 'node:path';
import { multi, sget, act } from '../../../lib/b12.js';
export default multi({
  id: 'audit-service-link',
  code: 'B12-006',
  group: 'arch12',
  order: 6006,
  who: ['admin', 'auditor'],
  st: 'B',
  closes: {
    'LC-316': [
      'B',
      'The ledger is verified and its checkpoints are signed by a separate process (tools/audit-service.js) that holds the signing key; the application only appends events',
    ],
    'LC-544': [
      'K',
      'The audit service reads the ledger directory and writes checkpoints to its own anchor directory and an optional witness URL, so it can run on another host with the ledger mounted read-only; running it on a second machine is the black-box part',
    ],
  },
  name: 'Separate audit service: external checkpoint signer and verifier',
  summary:
    'Run tools/audit-service.js as its own process (its own user and key folder). It reads the ledger read-only, checks every hash link, signs a checkpoint of the tip with a key the application never sees, appends it to the anchor file and can post it to a witness. Turn on “external signer” here and the application stops signing. This page shows the service’s last report; no report for three check intervals, or a TAMPERED report, raises a critical alert.',
  actions: [
    sget(
      'Audit service status',
      '/api/v1/b12/arch/audit-service',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin', 'auditor'] },
    ),
    act(
      'mode',
      'Set who signs checkpoints',
      'POST',
      '/api/v1/b12/arch/audit-service/mode',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        fields: [
          { name: 'external', type: 'bool', label: 'Audit service signs (application stops signing)' },
        ],
      },
    ),
  ],
  routes(ctx) {
    const cfg = ctx.kit.cfg('audit-signer', { external: false, intervalMs: 30000 });
    const dir = process.env.LC_AUDIT_SERVICE_DIR || path.join(ctx.cfg.dataDir, 'audit-service');
    const regFile = process.env.LC_AUDIT_PUBKEYS || path.join(dir, 'keys', 'registry.json');
    const orig = ctx.checkpoints.checkpoint;
    ctx.checkpoints.checkpoint = (reason = 'periodic') =>
      cfg.get().external && reason !== 'forced' ? null : orig(reason);
    ctx.checkpoints.local = orig;
    const syncKeys = () => {
      try {
        const ext = JSON.parse(fs.readFileSync(regFile, 'utf8')).keys;
        const reg = ctx.checkpoints.registry();
        for (const k of ext)
          if (!reg.keys.some(x => x.id === k.id))
            reg.keys.push({
              id: k.id,
              publicPem: k.publicPem,
              createdAt: k.createdAt,
              retiredAt: k.retiredAt || null,
              external: true,
            });
        return ext.length;
      } catch {
        return 0;
      }
    };
    const read = () => {
      let s = null;
      try {
        s = JSON.parse(fs.readFileSync(path.join(dir, 'status.json'), 'utf8'));
      } catch {}
      const c = cfg.get();
      const tip = ctx.audit.tip();
      const age = s ? Date.now() - s.checkedAt : null;
      const state = !s
        ? 'no report yet'
        : s.state === 'TAMPERED'
          ? 'TAMPERED'
          : age > 3 * c.intervalMs
            ? 'STALE'
            : 'ok';
      return {
        externalSigner: c.external,
        state,
        reportAgeMs: age,
        verifiedSeq: s?.verifiedSeq ?? null,
        signedSeq: s?.signedSeq ?? null,
        ledgerSeq: tip.seq,
        lagEvents: s ? tip.seq - s.verifiedSeq : null,
        keyId: s?.keyId || null,
        broken: s?.broken || null,
        witness: s?.witness || null,
        externalKeysKnown: syncKeys(),
        statusFile: path.join(dir, 'status.json'),
      };
    };
    ctx.route('GET', '/api/v1/b12/arch/audit-service', { need: 'any', roles: ['admin', 'auditor'] }, () => ({
      result: read(),
    }));
    ctx.route('POST', '/api/v1/b12/arch/audit-service/mode', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { external: 'bool' });
      const v = cfg.set({ external: b.external });
      ctx.log.audit(r, 'audit_signer.mode', { external: v.external });
      return { result: read() };
    });
    ctx.kit.every?.('b12-audit-service-watch', 60000, () => {
      const s = read();
      if (!s.externalSigner) return;
      if (s.state === 'TAMPERED' || s.state === 'STALE')
        ctx.kit.alert({
          kind: 'audit.service.' + s.state.toLowerCase(),
          severity: 'critical',
          text:
            s.state === 'TAMPERED'
              ? `The audit service reports the ledger chain broken at event ${s.broken?.at}`
              : 'The audit service has not reported for three intervals; checkpoints are not being signed',
          key: 'b12-audit-service',
        });
    });
  },
});
