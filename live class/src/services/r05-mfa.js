import crypto from 'node:crypto';
export default {
  id: 'mfa-totp',
  order: 5.8,
  codes: {
    'LC-367': [
      'P',
      'TOTP (RFC 6238) multi-factor authentication for privileged accounts',
      'Enrolment is voluntary at first login; enforced only once enrolled (mfaEnrollmentRequired flag returned otherwise)',
    ],
  },
  init(ctx) {
    const M = () => ctx.db.t('mfa');
    const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const enc = buf => {
      let bits = '',
        out = '';
      for (const b of buf) bits += b.toString(2).padStart(8, '0');
      for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
      return out;
    };
    const dec = s => {
      let bits = '';
      for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, '0');
      const out = [];
      for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
      return Buffer.from(out);
    };
    const code = (secret, step) => {
      const b = Buffer.alloc(8);
      b.writeBigUInt64BE(BigInt(step));
      const h = crypto.createHmac('sha1', dec(secret)).update(b).digest();
      const o = h[19] & 15;
      return String(
        (((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1000000,
      ).padStart(6, '0');
    };
    const ok = (secret, c) => {
      const s = Math.floor(Date.now() / 30000);
      return [-1, 0, 1].some(d => code(secret, s + d) === c);
    };
    ctx.totp = { code: (secret, t = Date.now()) => code(secret, Math.floor(t / 30000)) };
    ctx.mfa = {
      gate(user, c) {
        const m = M().find(x => x.userId === user.id && x.confirmed);
        if (!m) return;
        if (!c) throw new ctx.HttpError(401, 'mfa_code_required');
        if (!ok(m.secret, c)) {
          ctx.bus.emit('auth.failed', { path: 'mfa', externalId: user.externalId });
          throw new ctx.HttpError(401, 'mfa_code_invalid');
        }
      },
      enrollmentRequired: u =>
        (ctx.sysconf.mfaRequiredRoles || []).includes(u.role) &&
        !M().find(x => x.userId === u.id && x.confirmed),
    };
    ctx.route('POST', '/api/v1/auth/mfa/enroll', { need: 'any' }, r => {
      const secret = enc(crypto.randomBytes(20));
      const cur = M().find(x => x.userId === r.user.id);
      if (cur?.confirmed) throw new ctx.HttpError(409, 'already_enrolled');
      cur ? M().update(cur.id, { secret }) : M().insert({ userId: r.user.id, secret, confirmed: false });
      return {
        secret,
        otpauth: `otpauth://totp/MAU%20Business%20College:${r.user.externalId}?secret=${secret}&issuer=MAU%20Business%20College`,
      };
    });
    ctx.route('POST', '/api/v1/auth/mfa/confirm', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { code: 'str:6..6' });
      const m = M().find(x => x.userId === r.user.id);
      if (!m || !ok(m.secret, b.code)) throw new ctx.HttpError(400, 'mfa_code_invalid');
      M().update(m.id, { confirmed: true });
      ctx.log.audit(r, 'mfa.enrolled', {});
      return { enrolled: true };
    });
  },
};
