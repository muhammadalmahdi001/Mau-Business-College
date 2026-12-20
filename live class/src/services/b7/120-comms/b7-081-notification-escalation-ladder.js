// B7-081: a critical notice nobody has read is pushed to the phone, then sent by SMS, at set delays.
import { autoSvc, b7t, MINUTE } from '../../../lib/b7.js';
export default autoSvc({
  id: 'notification-escalation-ladder',
  code: 'B7-081',
  group: 'comms7',
  order: 942,
  name: 'Escalation ladder: unread critical notices pushed to the phone, then sent by SMS',
  who: ['admin'],
  summary:
    'For notices of the critical types (default: class cancelled, class rescheduled, class not held), still unread after the first delay a Web Push is sent (if the person has a device), and after the second delay an SMS (if the person has a verified number and is within the caps). Each step is taken once per notice and recorded. Classes that have already finished are not escalated.',
  def: { pushAfterMin: 3, smsAfterMin: 10, types: 'session.cancelled,session.rescheduled,class.missed' },
  labels: {
    pushAfterMin: 'Push after (minutes unread)',
    smsAfterMin: 'SMS after (minutes unread)',
    types: 'Critical types (comma list)',
  },
  ranges: { pushAfterMin: '1..120', smsAfterMin: '2..720' },
  everyMs: 60000,
  rows: 'log',
  cols: [
    { key: 'at', label: 'When', fmt: 'time' },
    { key: 'type', label: 'Notice' },
    { key: 'step', label: 'Step' },
    { key: 'result', label: 'Result' },
  ],
  run(ctx, cfg) {
    const L = b7t(ctx)('ladder');
    const types = new Set(
      String(cfg.types)
        .split(',')
        .map(x => x.trim())
        .filter(Boolean),
    );
    const now = Date.now();
    let steps = 0;
    const q = ctx.db
      .t('notifications')
      .where(
        n =>
          !n.read &&
          types.has(n.type) &&
          now - n.createdAt >= cfg.pushAfterMin * MINUTE &&
          now - n.createdAt < 6 * 3600000,
      );
    for (const n of q) {
      const done = L.where(x => x.notificationId === n.id).map(x => x.step);
      const age = now - n.createdAt;
      if (n.sessionId) {
        const s = ctx.db.t('sessions').get(n.sessionId);
        if (s && ['ended', 'archived'].includes(s.status) && n.type !== 'class.missed') continue;
      }
      if (!done.includes('push') && ctx.b7?.pushTo) {
        ctx.b7
          .pushTo(n.userId, { title: n.title, body: n.body, sessionId: n.sessionId, type: n.type })
          .then(c =>
            L.insert({
              at: Date.now(),
              notificationId: n.id,
              type: n.type,
              step: 'push',
              result: c ? 'delivered to ' + c + ' device(s)' : 'no device',
            }),
          )
          .catch(e =>
            L.insert({
              at: Date.now(),
              notificationId: n.id,
              type: n.type,
              step: 'push',
              result: 'error ' + e.message,
            }),
          );
        L.insert({ at: now, notificationId: n.id, type: n.type, step: 'push', result: 'attempting' });
        steps++;
      }
      if (age >= cfg.smsAfterMin * MINUTE && !done.includes('sms') && ctx.b7?.sendSms) {
        L.insert({ at: now, notificationId: n.id, type: n.type, step: 'sms', result: 'attempting' });
        ctx.b7.sendSms(n.userId, `${n.title}: ${String(n.body || '').slice(0, 120)}`).then(o =>
          L.insert({
            at: Date.now(),
            notificationId: n.id,
            type: n.type,
            step: 'sms',
            result: o.sent ? 'sent' : 'not sent: ' + o.reason,
          }),
        );
        steps++;
      }
    }
    for (const x of L.all()
      .sort((a, b) => b.at - a.at)
      .slice(500))
      L.remove(x.id);
    return { steps };
  },
  extra: ctx => ({
    log: b7t(ctx)('ladder')
      .all()
      .sort((a, b) => b.at - a.at)
      .slice(0, 60),
  }),
});
