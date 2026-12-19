// B3-133: every browser measures its own clock offset against the server (round-trip corrected) and reports it; people more than 60 seconds off are flagged because timed quizzes, late marks and deadlines show them wrong times.
export default {
  id: 'clock-skew-monitor',
  order: 190.9,
  group: 'media',
  codes: { 'B3-133': ['B', 'Clock-skew monitor: client-vs-server clock offset, flag and nudge when > 60 s'] },
  closes: {
    'LC-294': [
      'P',
      "Server-controlled timestamps; client clock skew now monitored. The server's own clock is still not checked against NTP.",
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin', 'trainer'],
    title: 'Clock skew',
    summary:
      "Offset = server time − (client request time + client response time) ÷ 2, so network delay is cancelled. Server timestamps stay authoritative; this only explains odd on-screen times. The server's own clock cannot be verified without an external time source.",
    liveGlobal: 'live/b3-133-clock.js',
    actions: [
      {
        id: 'run',
        label: 'Skewed clients',
        method: 'GET',
        path: '/api/v1/b3/clock/skewed',
        fields: [{ name: 'minSec', label: 'Minimum skew (s)', type: 'number', default: 60, optional: true }],
        auto: true,
        render: {
          type: 'table',
          rows: 'users',
          cols: [
            { key: 'name', label: 'Person' },
            { key: 'skewSec', label: 'Skew (s)' },
            { key: 'at', label: 'Measured', fmt: 'time' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const KV = () => ctx.db.t('kv');
    ctx.route('GET', '/api/v1/b3/clock', { need: 'any' }, () => ({ serverTs: Date.now() }));
    ctx.route('POST', '/api/v1/b3/clock', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { offsetMs: 'num:-864000000..864000000', rttMs: 'num:0..60000' });
      if (b.rttMs > 5000) return { ignored: 'rtt too high to trust' };
      const k = 'b3clock:' + r.user.id;
      const v = { offsetMs: Math.round(b.offsetMs), at: Date.now() };
      KV().get(k) ? KV().update(k, { v }) : KV().insert({ id: k, v });
      if (Math.abs(v.offsetMs) > 60000)
        ctx.notify([r.user.id], {
          type: 'clock.skew',
          title: 'Your device clock looks wrong',
          body: `Your device clock is about ${Math.round(Math.abs(v.offsetMs) / 1000)} seconds ${v.offsetMs > 0 ? 'behind' : 'ahead of'} the server. Timed quizzes and class times may look off. Turn on automatic date and time.`,
          dedupeKey: `clk:${r.user.id}:${ctx.kit.tz.dayKey(Date.now())}`,
        });
      return { ok: true, skewSec: Math.round(v.offsetMs / 1000) };
    });
    ctx.route('GET', '/api/v1/b3/clock/skewed', { need: 'any', roles: ['admin', 'trainer'] }, r => {
      const b = ctx.validate(r.query, { minSec: 'num:1..86400?' });
      const min = (b.minSec ?? 60) * 1000;
      const users = KV()
        .where(x => String(x.id).startsWith('b3clock:') && Math.abs(x.v.offsetMs) >= min)
        .map(x => {
          const uid = x.id.slice(8);
          return {
            userId: uid,
            name: ctx.kit.userName(uid),
            skewSec: Math.round(x.v.offsetMs / 1000),
            at: x.v.at,
          };
        })
        .filter(
          x => r.user.role === 'admin' || ctx.db.t('memberships').count(m => m.userId === x.userId) >= 0,
        );
      return { users: users.sort((a, c) => Math.abs(c.skewSec) - Math.abs(a.skewSec)) };
    });
  },
};
