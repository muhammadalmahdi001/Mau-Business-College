// B3-063: records who reacted, raised a hand, sent a feedback signal or spoke (client-reported speaking intervals) in each session. Reactions/hands/speaking are otherwise not stored, so this is the data source for the engagement features.
export default {
  id: 'activity-recorder',
  order: 140,
  group: 'engagement',
  codes: {
    'B3-063': [
      'P',
      'Activity recorder: per-member reaction, hand-raise, feedback-signal and speaking-time counts',
      'Speaking time is client-reported (no audio analysis); only activity after this service started is captured',
    ],
  },
  ui: {
    scope: 'session',
    who: ['staff'],
    title: 'Participation activity',
    summary:
      "Counts per member: reactions, hand raises, signals and speaking seconds (from the browser's own speaking flag; capped at 5 minutes per turn). Not a measure of quality.",
    actions: [
      {
        id: 'run',
        label: 'Activity counts',
        method: 'GET',
        path: '/api/v1/sessions/:sid/activity',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'members',
          cols: [
            { key: 'name', label: 'Member' },
            { key: 'reactions', label: 'Reactions' },
            { key: 'hands', label: 'Hands' },
            { key: 'signals', label: 'Signals' },
            { key: 'speakSec', label: 'Speaking (s)' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const st = sid => ctx.sstate(sid, 'b3-activity', { users: {}, signals: [] });
    const u = (s, id) =>
      (s.users[id] ??= { reactions: 0, hands: 0, signals: 0, speakMs: 0, speakStart: null });
    ctx.b3.activity = {
      state: st,
      of: (sid, id) => {
        const x = st(sid).users[id];
        return x
          ? { ...x, speakSec: Math.round(x.speakMs / 1000) }
          : { reactions: 0, hands: 0, signals: 0, speakMs: 0, speakSec: 0 };
      },
    };
    ctx.hooks.around.push(async (r, route, next) => {
      const out = await next();
      if (r.method !== 'POST' || !r.user || !r.session || !r.member) return out;
      const sid = r.session.id;
      const m = /\/sessions\/[^/]+\/(reactions|hand\/raise|media\/speaking|feedback-signal)$/.exec(r.path);
      if (!m) return out;
      const s = st(sid),
        x = u(s, r.user.id);
      if (m[1] === 'reactions') x.reactions++;
      else if (m[1] === 'hand/raise') x.hands++;
      else if (m[1] === 'feedback-signal') {
        x.signals++;
        s.signals.push({ userId: r.user.id, signal: r.body.signal, ts: Date.now() });
        if (s.signals.length > 500) s.signals.splice(0, 100);
      } else if (r.body.speaking) x.speakStart ??= Date.now();
      else if (x.speakStart) {
        x.speakMs += Math.min(Date.now() - x.speakStart, 5 * 60000);
        x.speakStart = null;
      }
      ctx.save();
      return out;
    });
    ctx.route('GET', '/api/v1/sessions/:sid/activity', { need: 'staff' }, r => ({
      members: ctx.kit.membersOf(r.session.id).map(m => ({
        userId: m.userId,
        name: m.displayName,
        role: m.role,
        ...ctx.b3.activity.of(r.session.id, m.userId),
      })),
    }));
  },
};
