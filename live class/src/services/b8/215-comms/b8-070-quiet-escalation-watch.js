// B8-070: critical notices that stayed unread while a person’s quiet hours were on are surfaced once when quiet hours end.
import { watched, clamp } from '../../../lib/b8.js';
export default watched({
  id: 'quiet-escalation-watch',
  code: 'B8-070',
  group: 'comms8',
  order: 1414,
  path: '/api/v1/b8/comms/quiet-escalation',
  name: 'Quiet-hours escalation: critical notices re-surfaced after quiet hours',
  summary:
    'A cancellation, rescheduling, exam, security or dispute notification that is still unread after the SLA (default 2 hours) for a person who has quiet hours set, and who is no longer inside them, is re-sent once as “Still unread”. Each notification is re-surfaced at most once.',
  fields: [{ name: 'slaHours', label: 'Unread longer than (h)', type: 'number', default: 2, optional: true }],
  cols: [
    { key: 'person', label: 'Person' },
    { key: 'type', label: 'Type' },
    { key: 'ageH', label: 'Unread (h)' },
  ],
  run(ctx, r) {
    const sla = clamp(r.query.slaHours, 2, 0.01, 72) * 3600000,
      now = Date.now();
    const rows = [];
    for (const n of ctx.db
      .t('notifications')
      .where(
        n =>
          !n.read &&
          !n.resurfaced &&
          /cancel|resched|exam|security|dispute|critical/.test(n.type) &&
          now - n.createdAt > sla,
      )) {
      if (!ctx.db.t('kv').get('b3quiet:' + n.userId)?.v?.enabled) continue;
      if (ctx.b3.quiet.heldMs(n.userId, now) > 0) continue;
      rows.push({
        person: ctx.kit.userName(n.userId),
        type: n.type,
        ageH: Math.round((now - n.createdAt) / 360000) / 10,
      });
      if (r.system) {
        ctx.db.t('notifications').update(n.id, { resurfaced: true });
        ctx.notify([n.userId], {
          type: 'critical.still_unread',
          sessionId: n.sessionId || undefined,
          title: 'Still unread: ' + n.title,
          body: n.body,
          dedupeKey: 'b8resurface:' + n.id,
        });
      }
    }
    return { rows, summary: `${rows.length} critical notice(s) re-surfaced.` };
  },
});
