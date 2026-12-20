// B3-120: people who opt in get ONE daily e-mail digest of their non-mandatory notifications instead of an e-mail for each; in-portal notifications are unchanged.
export default {
  id: 'notification-digest-batcher',
  order: 180.3,
  group: 'comms',
  codes: {
    'B3-120': ['B', 'Notification digest: opt-in daily batched e-mail replaces per-notification e-mails'],
  },
  ui: {
    scope: 'global',
    who: ['student', 'trainer', 'admin'],
    title: 'Daily e-mail digest',
    summary:
      'When on, you get one e-mail a day (at 07:00 Nairobi time) listing the last 24 hours of notifications, instead of one e-mail each. Cancellations, reschedules and dispute decisions still e-mail immediately.',
    actions: [
      {
        id: 'get',
        label: 'Status',
        method: 'GET',
        path: '/api/v1/b3/digest',
        fields: [],
        auto: true,
        render: { type: 'kv' },
      },
      {
        id: 'set',
        label: 'Save',
        method: 'PUT',
        path: '/api/v1/b3/digest',
        fields: [{ name: 'enabled', label: 'Use daily digest', type: 'checkbox', default: true }],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const MAND = ['session.cancelled', 'session.rescheduled', 'attendance.dispute.decision', 'digest.daily'];
    const KV = () => ctx.db.t('kv');
    const on = uid => !!KV().get('b3digest:' + uid)?.v;
    const orig = ctx.jobs.enqueue;
    ctx.jobs.enqueue = (name, payload, o = {}) => {
      if (name === 'email' && payload?.notificationId) {
        const n = ctx.db.t('notifications').get(payload.notificationId);
        if (n && !MAND.includes(n.type) && on(n.userId)) {
          ctx.db.t('notifications').update(n.id, { emailStatus: 'digested' });
          return { id: null, digested: true };
        }
      }
      return orig(name, payload, o);
    };
    ctx.route('GET', '/api/v1/b3/digest', { need: 'any' }, r => ({
      enabled: on(r.user.id),
      pendingItems: ctx.db
        .t('notifications')
        .count(n => n.userId === r.user.id && n.emailStatus === 'digested' && !n.digestedAt),
    }));
    ctx.route('PUT', '/api/v1/b3/digest', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { enabled: 'bool' });
      const k = 'b3digest:' + r.user.id;
      KV().get(k) ? KV().update(k, { v: b.enabled }) : KV().insert({ id: k, v: b.enabled });
      return { enabled: b.enabled };
    });
    ctx.kit.every(
      'notification-digest-batcher',
      900000,
      () => {
        const p = ctx.kit.tz.parts(Date.now());
        if (p.hh < 7) return { sent: 0, skipped: 'before 07:00' };
        const day = ctx.kit.tz.dayKey(Date.now());
        let n = 0;
        for (const uid of new Set(
          ctx.db
            .t('notifications')
            .where(x => x.emailStatus === 'digested' && !x.digestedAt)
            .map(x => x.userId),
        )) {
          const items = ctx.db
            .t('notifications')
            .where(x => x.userId === uid && x.emailStatus === 'digested' && !x.digestedAt)
            .sort((a, c) => a.createdAt - c.createdAt);
          const body =
            items
              .slice(0, 15)
              .map(x => `• ${x.title}: ${x.body}`)
              .join('\n') + (items.length > 15 ? `\n…and ${items.length - 15} more in the portal.` : '');
          if (
            ctx.notify([uid], {
              type: 'digest.daily',
              title: `Your daily digest (${items.length})`,
              body,
              dedupeKey: `digest:${uid}:${day}`,
            }).length
          ) {
            for (const x of items) ctx.db.t('notifications').update(x.id, { digestedAt: Date.now() });
            n++;
          }
        }
        return { sent: n };
      },
      { title: 'Notification digest' },
    );
  },
};
