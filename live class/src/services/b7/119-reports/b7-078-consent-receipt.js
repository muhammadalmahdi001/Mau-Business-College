// B7-078: a student can fetch a signed receipt proving which recording notice they accepted for a class, when, and what it said.
import crypto from 'node:crypto';
import { svc, get, kv, hmacHex, b7t } from '../../../lib/b7.js';
export default svc({
  id: 'consent-receipt',
  code: 'B7-078',
  closes: {
    'LC-398': ['P', 'The acknowledgement now has a signed receipt; consent withdrawal is not covered'],
  },
  group: 'reports7',
  order: 926,
  who: ['student', 'trainer', 'admin'],
  name: 'Consent receipt: signed record of the recording notice a person accepted for a class',
  summary:
    'For a class the person joined: notice version, SHA-256 of the notice text, time accepted, controller name, purposes and retention reference, and an HMAC signature the college can recompute. GET …/consent-receipt/verify checks a receipt’s signature. Staff can fetch a receipt for a student of their class.',
  actions: [
    get('My receipt', '/api/v1/b7/me/consent-receipt', kv('receipt'), {
      fields: [
        { name: 'sid', label: 'Class', ref: 'sessions', optional: false },
        { name: 'studentId', label: 'Student (staff only)', ref: 'students', optional: true },
      ],
    }),
  ],
  init(ctx) {
    const key = () => ctx.cfg.secrets.tokenSecret + ':consent-receipt';
    const NOTICE =
      'This class may be recorded (audio, video, shared screen, chat). Recordings are used for teaching, revision and assessment evidence by MAU Business College.';
    const build = (c, u, s) => {
      const body = {
        receiptId: 'cr_' + crypto.createHash('sha256').update(c.id).digest('hex').slice(0, 16),
        controller: 'MAU Business College',
        jurisdiction: 'KE (Data Protection Act, 2019)',
        subject: u.externalId,
        sessionId: s.id,
        noticeVersion: c.noticeVersion,
        noticeSha256: crypto.createHash('sha256').update(NOTICE).digest('hex'),
        acceptedAt: new Date(c.ts).toISOString(),
        purposes: ['teaching', 'revision', 'assessment evidence'],
        retention: 'per college retention policy',
      };
      return { ...body, signature: hmacHex(key(), JSON.stringify(body)) };
    };
    ctx.route('GET', '/api/v1/b7/me/consent-receipt', { need: 'any' }, r => {
      const s = ctx.db.t('sessions').get(r.query.sid);
      if (!s) throw new ctx.HttpError(404, 'session_not_found');
      let uid = r.user.id;
      if (r.query.studentId && r.query.studentId !== r.user.id) {
        ctx.kit.need(
          ['trainer', 'admin'].includes(r.user.role) &&
            (r.user.role === 'admin' || ctx.kit.staffIdsOf(s).includes(r.user.id)),
          403,
          'not_your_class',
        );
        uid = r.query.studentId;
      }
      const c = ctx.db
        .t('consents')
        .where(x => x.sessionId === s.id && x.userId === uid)
        .sort((a, b) => b.ts - a.ts)[0];
      if (!c) throw new ctx.HttpError(404, 'no_consent_recorded');
      return { receipt: build(c, ctx.db.t('users').get(uid), s) };
    });
    ctx.route('POST', '/api/v1/b7/consent-receipt/verify', { public: true }, r => {
      const { signature, ...body } = r.body?.receipt || {};
      if (!signature) throw new ctx.HttpError(400, 'receipt_required');
      return { valid: hmacHex(key(), JSON.stringify(body)) === signature };
    });
  },
});
