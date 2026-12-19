// B5-028: one-tap student pulse (too fast / unclear / too slow / all good) aggregated for the lead, with an alert when a large share is lost.
import { svc, act, kv } from '../../../lib/b5.js';
export default svc({
  id: 'pace-pulse',
  code: 'B5-028',
  group: 'live2',
  scope: 'session',
  order: 333,
  who: ['member'],
  st: 'K',
  live: 'live/b5-028-pulse.js',
  name: 'Pace pulse: anonymous-to-peers one-tap feedback to the lead',
  limit:
    'TEST IN BROWSER: the four-button student strip (frontend/js/live/b5-028-pulse.js) must render in a live class, post a pulse once per 60 s, and show the thank-you state. Server routes are smoke-tested.',
  summary:
    'Students press one of four buttons (max one per minute). Staff see counts and shares over the last N minutes; when 30% or more of active students say “too fast” or “unclear” within the window, one alert is raised to staff.',
  actions: [
    act('send', 'Send pulse', 'POST', '/api/v1/sessions/:sid/b5/pulse', kv(), {
      who: ['student'],
      fields: [
        {
          name: 'kind',
          label: 'Pulse',
          type: 'select',
          options: ['too_fast', 'unclear', 'too_slow', 'ok'],
          default: 'ok',
        },
      ],
    }),
    act('read', 'Pulse summary', 'GET', '/api/v1/sessions/:sid/b5/pulse', kv(), {
      who: ['staff'],
      auto: true,
      fields: [{ name: 'windowMin', label: 'Window (min)', type: 'number', default: 5, optional: true }],
    }),
  ],
  init(ctx) {
    const T = () => ctx.db.t('b5_pulse');
    const KINDS = ['too_fast', 'unclear', 'too_slow', 'ok'];
    ctx.route('POST', '/api/v1/sessions/:sid/b5/pulse', { need: 'member' }, r => {
      if (r.user.role !== 'student') throw new ctx.HttpError(403, 'students_only');
      const b = ctx.validate(r.body, { kind: 'enum:' + KINDS.join('|') });
      const now = Date.now();
      const prev = T()
        .where(x => x.sessionId === r.session.id && x.userId === r.user.id)
        .sort((a, c) => c.ts - a.ts)[0];
      if (prev && now - prev.ts < 60000)
        throw new ctx.HttpError(429, 'one_pulse_per_minute', {
          retryAfterSec: Math.ceil((60000 - (now - prev.ts)) / 1000),
        });
      T().insert({ sessionId: r.session.id, userId: r.user.id, kind: b.kind, ts: now });
      const win = T().where(x => x.sessionId === r.session.id && now - x.ts <= 300000);
      const latest = new Map();
      for (const x of win)
        if (!latest.has(x.userId) || latest.get(x.userId).ts < x.ts) latest.set(x.userId, x);
      const active = Math.max(
        1,
        ctx.kit.membersOf(r.session.id, m => m.role === 'student' && m.state === 'active').length,
      );
      const lost = [...latest.values()].filter(x => x.kind === 'too_fast' || x.kind === 'unclear').length;
      if (lost >= 3 && lost / active >= 0.3)
        ctx.kit.alert({
          kind: 'pace.pulse',
          severity: 'warn',
          sessionId: r.session.id,
          key: 'b5pulse:' + r.session.id,
          ttlMs: 10 * 60000,
          text: `${lost} of ${active} active students say the class is too fast or unclear.`,
        });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b5/pulse', { need: 'staff' }, r => {
      const w = Math.min(60, Math.max(1, Number(r.query.windowMin) || 5));
      const now = Date.now();
      const latest = new Map();
      for (const x of T().where(x => x.sessionId === r.session.id && now - x.ts <= w * 60000))
        if (!latest.has(x.userId) || latest.get(x.userId).ts < x.ts) latest.set(x.userId, x);
      const counts = Object.fromEntries(KINDS.map(k => [k, 0]));
      for (const x of latest.values()) counts[x.kind]++;
      const n = latest.size;
      const active = ctx.kit.membersOf(
        r.session.id,
        m => m.role === 'student' && m.state === 'active',
      ).length;
      return {
        windowMin: w,
        responders: n,
        activeStudents: active,
        counts,
        sharePct: Object.fromEntries(KINDS.map(k => [k, n ? Math.round((1000 * counts[k]) / n) / 10 : null])),
      };
    });
  },
});
