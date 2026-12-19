// B3-102: builds a signed manifest of everything held for a class (ledger event range with chain hashes, recordings with their SHA-256, counts of attendance, chat, polls, quizzes) so an evidence pack can later be checked for tampering.
import crypto from 'node:crypto';
import { canonical, sha256 } from '../../../core/util.js';
export default {
  id: 'session-evidence-manifest',
  order: 161.1,
  group: 'integrity',
  codes: {
    'B3-102': [
      'B',
      'Session evidence manifest: ledger range, recording hashes and record counts, HMAC-signed and re-verifiable',
    ],
  },
  ui: {
    scope: 'session',
    who: ['admin', 'trainer'],
    title: 'Evidence manifest',
    summary:
      'A signed inventory of what the system holds for this class. Paste a previously issued manifest into Verify to see whether the signature is genuine and whether the ledger events it covers are unchanged. It does not export the content itself.',
    actions: [
      {
        id: 'make',
        label: 'Build manifest',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/evidence-manifest',
        fields: [],
        render: { type: 'kv' },
      },
      {
        id: 'dl',
        label: 'Download manifest (.json)',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/evidence-manifest/download',
        fields: [],
        render: { type: 'download', file: 'evidence-manifest.json' },
      },
    ],
  },
  init(ctx) {
    const sec = ctx.cfg.secrets.linkSecret;
    const sign = body =>
      crypto
        .createHmac('sha256', sec)
        .update('manifest|' + sha256(canonical(body)))
        .digest('hex');
    const build = r => {
      const sid = r.session.id;
      const ev = ctx.audit.read().filter(e => e.sessionId === sid);
      const recs = ctx.db
        .t('recordings')
        .where(x => x.sessionId === sid)
        .map(x => ({ id: x.id, state: x.state, sha256: x.sha256 || null, disposedAt: x.disposedAt || null }));
      const body = {
        version: 1,
        sessionId: sid,
        generatedAt: new Date().toISOString(),
        ledger: {
          events: ev.length,
          firstSeq: ev[0]?.seq ?? null,
          lastSeq: ev[ev.length - 1]?.seq ?? null,
          firstHash: ev[0]?.hash ?? null,
          lastHash: ev[ev.length - 1]?.hash ?? null,
          rollup: sha256(ev.map(e => e.hash).join('')),
        },
        recordings: recs,
        counts: {
          attendance: ctx.kit.attendanceOf(sid).length,
          chat: ctx.db.t('chat').count(m => m.sessionId === sid),
          polls: ctx.db.t('polls').count(p => p.sessionId === sid),
          quizzes: ctx.db.t('quizzes').count(q => q.sessionId === sid),
          consents: ctx.db.t('consents').count(c => c.sessionId === sid),
        },
      };
      return { ...body, signature: sign(body) };
    };
    ctx.route('GET', '/api/v1/sessions/:sid/b3/evidence-manifest', { need: 'teaching' }, r => {
      const m = build(r);
      ctx.kit.audit(
        'evidence.manifest',
        { events: m.ledger.events },
        { sessionId: r.session.id, actorId: r.user.id, actorRole: r.access.relation },
      );
      return m;
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b3/evidence-manifest/download', { need: 'teaching' }, r => ({
      __raw: {
        body: JSON.stringify(build(r), null, 2),
        headers: {
          'content-type': 'application/json',
          'content-disposition': 'attachment; filename="evidence-manifest.json"',
        },
      },
    }));
    ctx.route(
      'POST',
      '/api/v1/b3/evidence-manifest/verify',
      { need: 'any', roles: ['admin', 'trainer'] },
      r => {
        const b = ctx.validate(r.body, { manifest: 'obj' });
        const { signature, ...body } = b.manifest;
        const sigOk = typeof signature === 'string' && signature === sign(body);
        let ledgerOk = null;
        if (sigOk && body.sessionId) {
          const ev = ctx.audit
            .read()
            .filter(e => e.sessionId === body.sessionId && e.seq <= (body.ledger?.lastSeq ?? -1));
          ledgerOk =
            sha256(ev.map(e => e.hash).join('')) === body.ledger.rollup && ev.length === body.ledger.events;
        }
        return { signatureValid: sigOk, ledgerUnchanged: ledgerOk };
      },
    );
  },
};
