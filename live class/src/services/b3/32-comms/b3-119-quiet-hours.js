// B3-119: each person can set quiet hours (Nairobi time); e-mail notifications created inside them are held and sent when the quiet window ends. Mandatory notices (cancellations, reschedules) always go straight through.
export default {
  id: 'quiet-hours',
  order: 180.2,
  group: 'comms',
  codes: { 'B3-119': ['B', 'Quiet hours: e-mail held until the window ends; mandatory notices bypass'] },
  ui: {
    scope: 'global',
    who: ['student', 'trainer', 'admin'],
    title: 'Quiet hours',
    summary:
      'Between your start and end hour (Nairobi time, 0–23) e-mails are held until the end hour. In-portal notifications still appear immediately. Cancellations and reschedules are never held.',
    actions: [
      {
        id: 'get',
        label: 'My quiet hours',
        method: 'GET',
        path: '/api/v1/b3/quiet-hours',
        fields: [],
        auto: true,
        render: { type: 'kv' },
      },
      {
        id: 'set',
        label: 'Save',
        method: 'PUT',
        path: '/api/v1/b3/quiet-hours',
        fields: [
          { name: 'from', label: 'From hour (0–23)', type: 'number', default: 22 },
          { name: 'to', label: 'To hour (0–23)', type: 'number', default: 6 },
          { name: 'enabled', label: 'Enabled', type: 'checkbox', default: true },
        ],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const MAND = ['session.cancelled', 'session.rescheduled', 'attendance.dispute.decision'];
    const KV = () => ctx.db.t('kv');
    const cfg = uid => KV().get('b3quiet:' + uid)?.v || null;
    const heldMs = (c, now) => {
      if (!c?.enabled) return 0;
      const p = ctx.kit.tz.parts(now);
      const inside = c.from > c.to ? p.hh >= c.from || p.hh < c.to : p.hh >= c.from && p.hh < c.to;
      if (!inside) return 0;
      const hoursLeft = (c.to - p.hh + 24) % 24 || 24;
      return Math.max(60000, hoursLeft * 3600000 - p.mm * 60000);
    };
    ctx.b3.quiet = { heldMs: (uid, now = Date.now()) => heldMs(cfg(uid), now) };
    const orig = ctx.jobs.enqueue;
    ctx.jobs.enqueue = (name, payload, o = {}) => {
      if (name === 'email' && payload?.notificationId) {
        const n = ctx.db.t('notifications').get(payload.notificationId);
        if (n && !MAND.includes(n.type)) {
          const d = heldMs(cfg(n.userId), Date.now());
          if (d) {
            ctx.db.t('notifications').update(n.id, { emailHeldUntil: Date.now() + d });
            return orig(name, payload, { ...o, delayMs: (o.delayMs || 0) + d });
          }
        }
      }
      return orig(name, payload, o);
    };
    ctx.route(
      'GET',
      '/api/v1/b3/quiet-hours',
      { need: 'any' },
      r => cfg(r.user.id) || { enabled: false, from: 22, to: 6 },
    );
    ctx.route('PUT', '/api/v1/b3/quiet-hours', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { from: 'int:0..23', to: 'int:0..23', enabled: 'bool?' });
      if (b.from === b.to) throw new ctx.HttpError(400, 'from_equals_to');
      const v = { from: b.from, to: b.to, enabled: b.enabled !== false };
      const k = 'b3quiet:' + r.user.id;
      KV().get(k) ? KV().update(k, { v }) : KV().insert({ id: k, v });
      return v;
    });
  },
};
