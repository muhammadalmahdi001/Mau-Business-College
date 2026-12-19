// B6-101: recomputes the digest of a sealed class and compares it with the ledger; if attendance, recordings, polls or chat changed after the seal it says which counts moved and points to the ledger events since.
import { svc, get, kv, F } from '../../../lib/b6.js';
import { digest } from './b6-100-session-evidence-seal.js';
export default svc({
  id: 'seal-verifier',
  code: 'B6-101',
  group: 'ledger6',
  order: 609.5,
  who: ['admin', 'auditor'],
  name: 'Seal verifier: has anything about a finished class changed since it was sealed?',
  closes: { 'LC-310': ['B', 'Sealed class evidence can be re-verified at any time'] },
  summary:
    'Returns match or changed, the sealed and current counts side by side, and the number and types of ledger events for that class after the seal (for example attendance corrections), which explain a legitimate change.',
  actions: [
    get('Verify class', '/api/v1/b6/ledger/seal-verify', kv(), {
      fields: [F.text('sessionId', 'Class session id', { optional: false })],
    }),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/ledger/seal-verify', { need: 'any', roles: ['admin', 'auditor'] }, r => {
      const b = ctx.validate(r.query, { sessionId: 'str:1..64' });
      const ev = ctx.audit.read();
      const seal = ev.filter(e => e.type === 'b6.session.sealed' && e.sessionId === b.sessionId).pop();
      if (!seal) throw new ctx.HttpError(404, 'not_sealed');
      const now = digest(ctx, b.sessionId);
      const after = ev.filter(e => e.sessionId === b.sessionId && e.seq > seal.seq);
      const types = {};
      for (const e of after) types[e.type] = (types[e.type] || 0) + 1;
      return {
        match: now.digest === seal.payload.digest,
        sealedAt: seal.ts,
        sealSeq: seal.seq,
        sealed: seal.payload,
        current: now,
        ledgerEventsSince: after.length,
        eventTypesSince: types,
      };
    });
  },
});
