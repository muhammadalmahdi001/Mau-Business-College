// B3-096: issues a signed attendance certificate for a student in a cohort (only if their rate meets the threshold) with a public verification link anyone can check without logging in.
import { letterhead, letterheadCentred } from '../../../lib/brand.js';
import crypto from 'node:crypto';
import { b64u } from '../../../core/util.js';
const esc = s =>
  String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export default {
  id: 'attendance-certificate',
  order: 160.5,
  group: 'integrity',
  codes: {
    'B3-096': ['B', 'Attendance certificate: HMAC-signed, threshold-gated, publicly verifiable, printable'],
  },
  ui: {
    scope: 'global',
    who: ['student', 'trainer', 'admin'],
    title: 'Attendance certificate',
    summary:
      "Issued only when attendance is at least the threshold (default 75%) over the cohort's ended classes. The certificate carries a signed token; the verify link shows whether the signature is genuine and the figures it was issued with. Students can only issue their own.",
    actions: [
      {
        id: 'issue',
        label: 'Issue certificate',
        method: 'POST',
        path: '/api/v1/b3/certificate',
        fields: [
          { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
          { name: 'studentId', label: 'Student (staff only)', ref: 'students', optional: true },
          { name: 'thresholdPct', label: 'Threshold %', type: 'number', default: 75, optional: true },
        ],
        render: {
          type: 'kv',
          keys: ['student', 'cohortId', 'ratePct', 'classes', 'issuedAt', 'verifyUrl', 'printUrl'],
        },
      },
    ],
  },
  init(ctx) {
    const sec = ctx.cfg.secrets.linkSecret;
    const sig = s =>
      crypto
        .createHmac('sha256', sec)
        .update('cert|' + s)
        .digest('base64url');
    const pack = c => {
      const b = b64u(JSON.stringify(c));
      return b + '.' + sig(b);
    };
    const unpack = t => {
      const [b, s] = String(t).split('.');
      if (!b || !s || sig(b) !== s) return null;
      try {
        return JSON.parse(Buffer.from(b, 'base64url').toString());
      } catch {
        return null;
      }
    };
    const revoked = () => new Set(ctx.db.t('kv').get('b3certrevoked')?.v || []);
    ctx.route(
      'POST',
      '/api/v1/b3/certificate',
      { need: 'any', roles: ['student', 'trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.body, {
          cohortId: 'str:1..40',
          studentId: 'str:1..64?',
          thresholdPct: 'num:1..100?',
        });
        const th = b.thresholdPct ?? 75;
        let uid = r.user.id;
        if (r.user.role !== 'student') {
          ctx.kit.needCohort(r, b.cohortId);
          uid = b.studentId;
          if (!uid) throw new ctx.HttpError(400, 'studentId_required');
        } else if (b.studentId && b.studentId !== r.user.id)
          throw new ctx.HttpError(403, 'own_certificate_only');
        const u = ctx.kit.user(uid);
        if (!u || u.role !== 'student') throw new ctx.HttpError(404, 'student_not_found');
        if (!ctx.portal.isEnrolled(u.externalId, b.cohortId)) throw new ctx.HttpError(403, 'not_enrolled');
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const rate = M.rate(uid, M.sessions);
        if (rate.counted < 1) throw new ctx.HttpError(409, 'no_classes_counted');
        if (rate.pct < th)
          throw new ctx.HttpError(409, 'below_threshold', { ratePct: rate.pct, thresholdPct: th });
        const cert = {
          n: 'cert_' + crypto.randomBytes(5).toString('hex'),
          uid,
          student: u.name,
          ext: u.externalId,
          cohortId: b.cohortId,
          ratePct: rate.pct,
          classes: rate.counted,
          thresholdPct: th,
          iat: Date.now(),
        };
        const token = pack(cert);
        ctx.kit.audit(
          'certificate.issued',
          { cert: cert.n, cohortId: b.cohortId, ratePct: rate.pct },
          { actorId: r.user.id, actorRole: r.user.role, targetId: uid },
        );
        return {
          student: u.name,
          cohortId: b.cohortId,
          ratePct: rate.pct,
          classes: rate.counted,
          issuedAt: new Date(cert.iat).toISOString(),
          verifyUrl: `/api/v1/public/b3/certificate/${token}`,
          printUrl: `/api/v1/public/b3/certificate/${token}/print`,
          token,
        };
      },
    );
    ctx.route('GET', '/api/v1/public/b3/certificate/:token', { public: true }, r => {
      const c = unpack(r.params.token);
      if (!c) return { valid: false, reason: 'signature does not match' };
      if (revoked().has(c.n)) return { valid: false, reason: 'revoked', certificate: c.n };
      return {
        valid: true,
        certificate: c.n,
        student: c.student,
        externalId: c.ext,
        cohortId: c.cohortId,
        ratePct: c.ratePct,
        classes: c.classes,
        thresholdPct: c.thresholdPct,
        issuedAt: new Date(c.iat).toISOString(),
      };
    });
    ctx.route('GET', '/api/v1/public/b3/certificate/:token/print', { public: true }, r => {
      const c = unpack(r.params.token);
      const ok = c && !revoked().has(c.n);
      const body = ok
        ? `<h1>Certificate of Attendance</h1><p><b>${esc(c.student)}</b> (${esc(c.ext)})</p><p>attended <b>${c.ratePct}%</b> of ${c.classes} counted classes in cohort <b>${esc(c.cohortId)}</b>.</p><p>Issued ${new Date(c.iat).toISOString().slice(0, 10)} · No. ${esc(c.n)}</p><p style="font-size:12px">Verify at /api/v1/public/b3/certificate/${esc(r.params.token)}</p>`
        : '<h1>Invalid or revoked certificate</h1>';
      return {
        __raw: {
          body: `<!doctype html><meta charset=utf-8><title>Certificate</title><body style="font:18px Georgia,serif;max-width:640px;margin:60px auto;border:6px double #333;padding:40px;text-align:center">${letterheadCentred('Live Class attendance')}${body}</body>`,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        },
      };
    });
    ctx.route('POST', '/api/v1/b3/certificate/:n/revoke', { need: 'any', roles: ['admin'] }, r => {
      const cur = [...revoked(), r.params.n];
      ctx.db.t('kv').get('b3certrevoked')
        ? ctx.db.t('kv').update('b3certrevoked', { v: cur })
        : ctx.db.t('kv').insert({ id: 'b3certrevoked', v: cur });
      ctx.kit.audit('certificate.revoked', { cert: r.params.n }, { actorId: r.user.id, actorRole: 'admin' });
      return { revoked: r.params.n };
    });
  },
};
