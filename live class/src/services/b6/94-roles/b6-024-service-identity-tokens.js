// B6-024: bots, recording workers and other machine accounts get their own short-lived signed tokens with named scopes; they are never members of a class and never counted toward 21.
import crypto from 'node:crypto';
import { svc, act, get, kv, tbl, F, hmac, secretOf, sha } from '../../../lib/b6.js';
const SCOPES = ['heartbeat', 'job.report', 'recording.report', 'metrics.push'];
export default svc({
  id: 'service-identity-tokens',
  code: 'B6-024',
  group: 'roles6',
  order: 632,
  who: ['admin'],
  name: 'Service identities: scoped machine tokens that never occupy a participant seat',
  closes: {
    'LC-007': [
      'B',
      'Service identities are issued, scoped, expiring, revocable and logged apart from people',
    ],
  },
  summary:
    'An admin issues a token for a named worker with chosen scopes and a lifetime (up to 30 days). The token is shown once; only its hash is stored. Presenting it in “x-service-token” works on the service routes only and cannot open a class or take a seat.',
  actions: [
    act('issue', 'Issue token', 'POST', '/api/v1/b6/service/identities', kv(), {
      fields: [
        F.text('name', 'Service name', { optional: false }),
        F.text('scopes', 'Scopes (comma separated: ' + SCOPES.join(', ') + ')', { optional: false }),
        F.num('ttlDays', 'Lifetime (days)', 7),
      ],
    }),
    get(
      'Identities',
      '/api/v1/b6/service/identities',
      tbl(
        'rows',
        'name|Name',
        'scopes|Scopes',
        'expires|Expires|time',
        'lastUsed|Last used|time',
        'revoked|Revoked|bool',
      ),
    ),
    act('revoke', 'Revoke', 'POST', '/api/v1/b6/service/identities/:id/revoke', kv(), {
      fields: [F.text('id', 'Identity id', { optional: false })],
      confirm: 'Revoke this service identity?',
    }),
  ],
  init(ctx) {
    const S = () => ctx.db.t('b6_service_ids');
    ctx.b6service = {
      verify: (req, scope) => {
        const tok = String(req.headers['x-service-token'] || '');
        const [id, secret] = tok.split('.');
        const row = id && S().get(id);
        if (!row || row.revoked || row.expires < Date.now() || !secret) return null;
        const a = Buffer.from(sha(secret)),
          b = Buffer.from(row.hash);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
        if (scope && !row.scopes.includes(scope)) return null;
        S().update(row.id, { lastUsed: Date.now() });
        return row;
      },
    };
    ctx.route('POST', '/api/v1/b6/service/identities', { need: 'admin', status: 201 }, r => {
      const b = ctx.validate(r.body, { name: 'str:2..60', scopes: 'str:3..200', ttlDays: 'int:1..30?' });
      const scopes = [
        ...new Set(
          b.scopes
            .split(',')
            .map(x => x.trim())
            .filter(Boolean),
        ),
      ];
      const bad = scopes.filter(x => !SCOPES.includes(x));
      if (bad.length || !scopes.length)
        throw new ctx.HttpError(400, 'unknown_scope', { allowed: SCOPES, bad });
      const secret = crypto.randomBytes(24).toString('base64url');
      const row = S().insert({
        name: b.name,
        scopes,
        hash: sha(secret),
        expires: Date.now() + (b.ttlDays || 7) * 864e5,
        revoked: false,
        lastUsed: null,
        by: r.user.id,
      });
      ctx.log.audit(r, 'b6.service_identity.issued', { name: b.name, scopes, expires: row.expires }, row.id);
      return { id: row.id, token: row.id + '.' + secret, scopes, expires: row.expires, note: 'Shown once.' };
    });
    ctx.route('GET', '/api/v1/b6/service/identities', { need: 'admin' }, () => ({
      rows: S()
        .all()
        .map(x => ({
          id: x.id,
          name: x.name,
          scopes: x.scopes.join(', '),
          expires: x.expires,
          lastUsed: x.lastUsed,
          revoked: x.revoked,
        })),
    }));
    ctx.route('POST', '/api/v1/b6/service/identities/:id/revoke', { need: 'admin' }, r => {
      const x = S().get(r.params.id);
      if (!x) throw new ctx.HttpError(404, 'identity_not_found');
      S().update(x.id, { revoked: true });
      ctx.log.audit(r, 'b6.service_identity.revoked', { name: x.name }, x.id);
      return { ok: true };
    });
  },
});
