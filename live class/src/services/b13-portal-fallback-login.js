// B13-001: sign-in keeps working for students and trainers while the college portal is unreachable.
// The portal stays the only authority: every sign-in is checked live. Only if the portal cannot be reached
// (network error, timeout or a 5xx answer; never after a 401) is a salted scrypt verifier used, and only for a
// person who signed in through the portal before, is still active in the last synced directory, and whose verifier
// is younger than LC_FALLBACK_DAYS (default 14). Admin and auditor roles never use it (they sign in with MFA).
// Passwords are never stored: only salted scrypt verifiers, written after a successful portal check.
import crypto from 'node:crypto';
const ROLES = new Set(['student', 'trainer']);
const scrypt = (pw, salt) =>
  new Promise((ok, no) =>
    crypto.scrypt(pw, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? no(e) : ok(k))),
  );
export default {
  id: 'portal-fallback-login',
  order: 211,
  group: 'integration',
  codes: {
    'B13-001': [
      'P',
      'Portal-outage sign-in: salted scrypt verifier cache for students and trainers, used only when the portal is unreachable',
      'not exercised against the real portal; verifiers live in the data store (and its PostgreSQL snapshot); a password changed at the portal during an outage keeps the old password valid here until the portal is back or the verifier ages out',
    ],
  },
  init(ctx) {
    const base = process.env.LC_PORTAL_URL;
    if (!base || ctx.portal?.kind !== 'http') return; // nothing to fall back from
    const key = process.env.LC_PORTAL_KEY || '';
    const days = +process.env.LC_FALLBACK_DAYS || 14;
    const T = () => ctx.db.t('fallback_login');
    ctx.portal.authenticate = async (ext, pw) => {
      let res;
      try {
        res = await fetch(base.replace(/\/$/, '') + '/auth', {
          method: 'POST',
          headers: { 'x-portal-key': key, 'content-type': 'application/json' },
          body: JSON.stringify({ externalId: ext, password: pw }),
          signal: AbortSignal.timeout(8000),
        });
      } catch (e) {
        res = null;
        ctx.bus.emit('integration.portal_down', { error: e.message });
      }
      if (res && res.status < 500) {
        if (!res.ok) return null; // the portal answered: wrong password, locked, no access. No fallback.
        const p = await res.json().catch(() => null);
        if (!p?.externalId) return null;
        if (ROLES.has(p.role)) {
          const salt = crypto.randomBytes(16);
          const row = { id: p.externalId, salt: salt.toString('hex'), hash: (await scrypt(pw, salt)).toString('hex'), at: Date.now() };
          T().get(row.id) ? T().update(row.id, row) : T().insert(row);
          ctx.save?.();
        }
        return { externalId: p.externalId, name: p.name, role: p.role };
      }
      // portal unreachable
      const v = T().get(ext);
      const prof = ctx.portal.profile(ext);
      if (!v || !prof || !ROLES.has(prof.role) || Date.now() - v.at > days * 86400000) return null;
      const got = await scrypt(pw, Buffer.from(v.salt, 'hex'));
      if (!crypto.timingSafeEqual(got, Buffer.from(v.hash, 'hex'))) return null;
      ctx.audit.append({ type: 'auth.fallback_login', actorId: ext, payload: { reason: 'portal_unreachable' } });
      return { externalId: prof.externalId, name: prof.name, role: prof.role };
    };
  },
};
