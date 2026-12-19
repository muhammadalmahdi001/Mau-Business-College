// B3-059: flags pairs of accounts that repeatedly join from the same network+browser signature (possible account sharing / proxy attendance). Signatures are salted hashes; a prompt for human review, never proof.
import crypto from 'node:crypto';
export default {
  id: 'proxy-attendance-detector',
  order: 133.1,
  group: 'attendance',
  codes: {
    'B3-059': [
      'P',
      'Proxy-attendance detector: repeated shared network+browser signatures between accounts (review prompt)',
      'Shared campus/home Wi-Fi with identical browsers causes false positives; only joins made after this service started are observed',
    ],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Shared-signature review',
    summary:
      'On each join we store a salted hash of IP + user-agent (never the raw values). Pairs of students sharing a signature in several classes are listed with the co-occurrence ratio. Shared Wi-Fi is the commonest innocent cause.',
    actions: [
      {
        id: 'run',
        label: 'Pairs to review',
        method: 'GET',
        path: '/api/v1/b3/attendance/shared-signatures',
        fields: [
          { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
          { name: 'minClasses', label: 'Minimum classes together', type: 'number', default: 3 },
        ],
        render: {
          type: 'table',
          rows: 'pairs',
          cols: [
            { key: 'a', label: 'Account A' },
            { key: 'b', label: 'Account B' },
            { key: 'together', label: 'Classes with shared signature' },
            { key: 'bothAttended', label: 'Classes both attended' },
            { key: 'ratio', label: 'Ratio' },
          ],
        },
        note: 'disclaimer',
      },
    ],
  },
  init(ctx) {
    const T = () => ctx.db.t('b3_joinsig');
    const salt = ctx.cfg.secrets.linkSecret;
    const trust = process.env.LC_TRUST_PROXY === '1';
    const sig = r =>
      crypto
        .createHmac('sha256', salt)
        .update(
          'sig|' +
            (trust
              ? String(r.headers['x-forwarded-for'] || '')
                  .split(',')[0]
                  .trim()
              : '') +
            '|' +
            (r.ip || '') +
            '|' +
            (r.headers['user-agent'] || ''),
        )
        .digest('base64url')
        .slice(0, 16);
    ctx.hooks.around.push(async (r, route, next) => {
      const out = await next();
      if (
        r.method === 'POST' &&
        /\/sessions\/[^/]+\/join$/.test(r.path) &&
        r.user &&
        r.session &&
        r.access?.relation === 'student' &&
        out?.state === 'active'
      ) {
        const s = sig(r);
        if (!T().find(x => x.sessionId === r.session.id && x.userId === r.user.id && x.sig === s))
          T().insert({ sessionId: r.session.id, userId: r.user.id, sig: s });
      }
      return out;
    });
    ctx.route(
      'GET',
      '/api/v1/b3/attendance/shared-signatures',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40', minClasses: 'int:2..50?' });
        ctx.kit.needCohort(r, b.cohortId);
        const ids = new Set(ctx.kit.endedSessions({ cohortId: b.cohortId }).map(s => s.id));
        const by = new Map(),
          pairs = new Map();
        const rows = T().where(x => ids.has(x.sessionId));
        for (const x of rows) {
          const k = x.sessionId + '|' + x.sig;
          (by.get(k) || by.set(k, new Set()).get(k)).add(x.userId);
        }
        for (const set of by.values()) {
          const u = [...set].sort();
          for (let i = 0; i < u.length; i++)
            for (let j = i + 1; j < u.length; j++) {
              const k = u[i] + '|' + u[j];
              pairs.set(k, (pairs.get(k) || 0) + 1);
            }
        }
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const out = [];
        for (const [k, n] of pairs) {
          if (n < (b.minClasses || 3)) continue;
          const [a, c] = k.split('|');
          const both = M.sessions.filter(
            s => ctx.kit.ATTENDED.includes(M.status(s.id, a)) && ctx.kit.ATTENDED.includes(M.status(s.id, c)),
          ).length;
          out.push({
            a: ctx.kit.userName(a),
            b: ctx.kit.userName(c),
            together: n,
            bothAttended: both,
            ratio: both ? Math.round((100 * n) / both) / 100 : null,
          });
        }
        ctx.kit.audit(
          'attendance.shared_signature_viewed',
          { cohortId: b.cohortId, pairs: out.length },
          { actorId: r.user.id, actorRole: r.user.role },
        );
        return {
          pairs: out.sort((x, y) => y.together - x.together),
          disclaimer:
            'A prompt for human review, not evidence of misconduct. Shared Wi-Fi with the same browser is a common innocent cause.',
        };
      },
    );
  },
};
