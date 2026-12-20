// B8-022: students whose account joined from a second device in several different classes within the window.
import { watched, clamp, nowOf, mine } from '../../../lib/b8.js';
export default watched({
  id: 'account-sharing-suspects',
  code: 'B8-022',
  group: 'attend8',
  order: 1108,
  alert: 'attendance.account_sharing',
  path: '/api/v1/b8/attend/account-sharing',
  name: 'Account-sharing suspects: repeated second-device joins across classes',
  summary:
    'Counts the classes in which the account was detected on more than one device. A student with at least the threshold (default 3) of such classes in the last 30 days is listed; one device in one class is normal and is not listed.',
  fields: [
    { name: 'minClasses', label: 'Min classes', type: 'number', default: 3, optional: true },
    { name: 'days', label: 'Look back (days)', type: 'number', default: 30, optional: true },
  ],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'classes', label: 'Classes with 2nd device' },
    { key: 'events', label: 'Detections' },
  ],
  run(ctx, r) {
    const since = nowOf(r) - clamp(r.query.days, 30, 1, 365) * 86400000,
      min = clamp(r.query.minClasses, 3, 1, 50);
    const m = new Map();
    for (const e of ctx.db.t('mevents').where(e => e.type === 'multi_device_detected' && e.ts >= since)) {
      const s = ctx.db.t('sessions').get(e.sessionId);
      if (!s || !mine(ctx, r, s)) continue;
      const x = m.get(e.userId) || { sessions: new Set(), events: 0 };
      x.sessions.add(e.sessionId);
      x.events++;
      m.set(e.userId, x);
    }
    const rows = [...m]
      .filter(([, x]) => x.sessions.size >= min)
      .map(([u, x]) => ({ student: ctx.kit.userName(u), classes: x.sessions.size, events: x.events }))
      .sort((a, b) => b.classes - a.classes);
    return { rows, summary: `${rows.length} account(s) listed.` };
  },
});
