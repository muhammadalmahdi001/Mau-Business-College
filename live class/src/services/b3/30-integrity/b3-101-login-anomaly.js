// B3-101: detects login abuse: bursts of failed sign-ins against one account or from one address, and a successful sign-in right after repeated failures; alerts admins.
import { autoUi } from '../../../core/kit.js';
const DEF = { windowMin: 10, failsPerAccount: 5, failsPerIp: 12 };
export default {
  id: 'login-anomaly',
  order: 161,
  group: 'integrity',
  codes: {
    'B3-101': ['B', 'Login anomaly: failed-login bursts per account/address and success-after-failures'],
  },
  ui: autoUi('login-anomaly', {
    title: 'Login anomalies',
    summary:
      'Counts failed logins (since the server started: failures are held in memory, not the ledger) per account and per address inside the window, and flags a success that follows ≥ 3 failures on the same account. Complements, not replaces, the login rate limiter.',
    def: DEF,
    labels: {
      windowMin: 'Window (min)',
      failsPerAccount: 'Fails per account',
      failsPerIp: 'Fails per address',
    },
    who: ['admin'],
    rows: 'recent',
    cols: [
      { key: 'kind', label: 'Type' },
      { key: 'subject', label: 'Account / address' },
      { key: 'count', label: 'Failures' },
      { key: 'lastAt', label: 'Last', fmt: 'time' },
    ],
  }),
  init(ctx) {
    const fails = [];
    const succ = [];
    ctx.bus.on('auth.failed', e => {
      fails.push({ ts: Date.now(), ip: e.ip, id: e.externalId });
      if (fails.length > 5000) fails.shift();
    });
    ctx.bus.on('audit', e => {
      if (e.type === 'auth.login') {
        const u = ctx.kit.user(e.actorId);
        succ.push({ ts: e.ts, id: u?.externalId, userId: e.actorId });
        if (succ.length > 2000) succ.shift();
      }
    });
    const eval_ = c => {
      const from = Date.now() - c.windowMin * 60000;
      const f = fails.filter(x => x.ts > from);
      const out = [];
      const cnt = (key, lim, kind) => {
        const m = new Map();
        for (const x of f) {
          const e = m.get(x[key]) || { count: 0, lastAt: 0 };
          e.count++;
          e.lastAt = x.ts;
          m.set(x[key], e);
        }
        for (const [k, e] of m) if (e.count >= lim) out.push({ kind, subject: k, ...e });
      };
      cnt('id', c.failsPerAccount, 'account burst');
      cnt('ip', c.failsPerIp, 'address burst');
      for (const s of succ.filter(x => x.ts > from)) {
        const n = f.filter(x => x.id === s.id && x.ts < s.ts).length;
        if (n >= 3) out.push({ kind: 'success after failures', subject: s.id, count: n, lastAt: s.ts });
      }
      return out;
    };
    ctx.kit.auto('login-anomaly', DEF, {
      ranges: { windowMin: '1..120', failsPerAccount: '2..100', failsPerIp: '3..500' },
      title: 'Login anomaly',
      every: [
        60000,
        c => {
          let n = 0;
          for (const x of eval_(c)) {
            const al = ctx.kit.alert({
              kind: 'integrity.login',
              key: `login:${x.kind}:${x.subject}:${Math.floor(x.lastAt / 600000)}`,
              severity: x.kind === 'success after failures' ? 'high' : 'warn',
              audience: ctx.kit.adminIds(),
              ttlMs: 3600000,
              text: `${x.kind}: ${x.subject} (${x.count} failed sign-ins)`,
            });
            if (!al.duplicate) n++;
          }
          return { alerts: n };
        },
      ],
      extra: (r, c) => ({ recent: eval_(c) }),
    });
  },
};
