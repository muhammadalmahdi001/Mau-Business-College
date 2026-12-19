// B7-076: a student can obtain a signed attendance credential for a cohort that anyone can verify later, online, without logging in.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, act, kv, F, b7t, round, b64u } from '../../../lib/b7.js';
import { canonical } from '../../../core/util.js';
export default svc({
  id: 'attendance-credential',
  code: 'B7-076',
  group: 'reports7',
  order: 924,
  who: ['student', 'trainer', 'admin'],
  name: 'Signed attendance credential: Ed25519-signed statement of attendance anyone can verify, with revocation',
  summary:
    'A student requests a credential for a cohort: issuer, name, cohort, classes counted, share attended, period, issue time and a random id, signed with an Ed25519 key kept in the data directory (created on first use). Anyone can POST it to the public verify endpoint, which re-checks the signature, the stored record and revocation. Administrators can revoke by id. Needs at least 75% attendance to issue (changeable).',
  actions: [
    act('issue', 'Get my credential', 'POST', '/api/v1/b7/credentials/issue', kv('credential'), {
      fields: [
        F.cohort({ optional: false }),
        { name: 'studentId', label: 'Student (staff only)', ref: 'students', optional: true },
      ],
    }),
    get('Public key', '/api/v1/b7/credentials/key', kv(), { who: ['admin'] }),
    act('revoke', 'Revoke by id', 'POST', '/api/v1/b7/credentials/revoke', kv(), {
      who: ['admin'],
      fields: [F.text('id', 'Credential id', { optional: false })],
    }),
  ],
  init(ctx) {
    const T = b7t(ctx)('credentials');
    const cfg = ctx.kit.cfg('attendance-credential', {
      minPct: 75,
      issuer: 'MAU Business College Live Class',
    });
    const kf = path.join(ctx.cfg.dataDir, 'keys', 'vc-ed25519.pem');
    let priv;
    if (fs.existsSync(kf)) priv = crypto.createPrivateKey(fs.readFileSync(kf));
    else {
      const kp = crypto.generateKeyPairSync('ed25519');
      fs.mkdirSync(path.dirname(kf), { recursive: true });
      fs.writeFileSync(kf, kp.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
      priv = kp.privateKey;
    }
    const pub = crypto.createPublicKey(priv);
    const jwk = pub.export({ format: 'jwk' });
    const sign = body => b64u(crypto.sign(null, Buffer.from(canonical(body)), priv));
    ctx.b7 = ctx.b7 || {};
    ctx.b7.verifyCredential = vc => {
      try {
        const { proof, ...body } = vc;
        if (!proof?.jws) return { valid: false, reason: 'no_proof' };
        const ok = crypto.verify(
          null,
          Buffer.from(canonical(body)),
          pub,
          Buffer.from(proof.jws, 'base64url'),
        );
        if (!ok) return { valid: false, reason: 'signature_mismatch' };
        const row = T.get(body.id);
        if (!row) return { valid: false, reason: 'unknown_credential' };
        if (row.revoked) return { valid: false, reason: 'revoked' };
        return {
          valid: true,
          issued: body.issuanceDate,
          subject: body.credentialSubject.name,
          cohort: body.credentialSubject.cohort,
        };
      } catch {
        return { valid: false, reason: 'malformed' };
      }
    };
    ctx.route('POST', '/api/v1/b7/credentials/issue', { need: 'any', status: 201 }, r => {
      const b = ctx.validate(r.body, { cohortId: 'str:1..60', studentId: 'str:1..64?' });
      let uid = r.user.id;
      if (r.user.role !== 'student') {
        if (!b.studentId) throw new ctx.HttpError(400, 'studentId_required');
        ctx.kit.needCohort(r, b.cohortId);
        uid = b.studentId;
      }
      const u = ctx.db.t('users').get(uid);
      if (!u || !ctx.portal.isEnrolled(u.externalId, b.cohortId))
        throw new ctx.HttpError(403, 'not_enrolled');
      const m = ctx.kit.matrix({ cohortId: b.cohortId });
      const rt = m.rate(uid);
      if (!rt.counted) throw new ctx.HttpError(409, 'no_counted_classes');
      if (rt.pct < cfg.get().minPct)
        throw new ctx.HttpError(422, 'attendance_below_threshold', {
          required: cfg.get().minPct,
          actual: rt.pct,
        });
      const id = 'urn:lc:cred:' + crypto.randomBytes(12).toString('hex');
      const first = m.sessions[0],
        last = m.sessions[m.sessions.length - 1];
      const body = {
        '@context': ['https://www.w3.org/2018/credentials/v1'],
        id,
        type: ['VerifiableCredential', 'AttendanceCredential'],
        issuer: cfg.get().issuer,
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
          name: u.name,
          studentRef: u.externalId,
          cohort: b.cohortId,
          classesCounted: rt.counted,
          classesAttended: rt.attended,
          attendancePct: rt.pct,
          from: new Date(first.actualStart || first.plannedStart).toISOString().slice(0, 10),
          to: new Date(last.actualStart || last.plannedStart).toISOString().slice(0, 10),
        },
      };
      const vc = {
        ...body,
        proof: {
          type: 'Ed25519-JCS-Signature',
          created: body.issuanceDate,
          verificationMethod: 'GET /api/v1/b7/credentials/key',
          jws: sign(body),
        },
      };
      T.insert({ id, userId: uid, cohortId: b.cohortId, pct: rt.pct, issuedBy: r.user.id });
      ctx.log.audit(r, 'b7.credential.issued', { cohortId: b.cohortId, pct: rt.pct }, uid);
      return { credential: vc };
    });
    ctx.route('POST', '/api/v1/b7/credentials/verify', { public: true }, r => {
      const vc = r.body?.credential || r.body;
      if (!vc || typeof vc !== 'object') throw new ctx.HttpError(400, 'credential_required');
      return ctx.b7.verifyCredential(vc);
    });
    ctx.route('GET', '/api/v1/b7/credentials/key', { public: true }, () => ({ alg: 'Ed25519', jwk }));
    ctx.route('POST', '/api/v1/b7/credentials/revoke', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { id: 'str:3..80' });
      const row = T.get(b.id);
      if (!row) throw new ctx.HttpError(404, 'credential_not_found');
      T.update(row.id, { revoked: true, revokedAt: Date.now() });
      ctx.log.audit(r, 'b7.credential.revoked', {}, row.id);
      return { revoked: true };
    });
  },
});
