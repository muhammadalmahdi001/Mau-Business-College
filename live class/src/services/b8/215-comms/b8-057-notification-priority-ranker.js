// B8-057: scores every unread notification 0–100 (type, how soon the related class starts, age) and lists what to read first.
import { rpt, round } from '../../../lib/b8.js';
export const priority = (ctx, n, now = Date.now()) => {
  let b = /cancel|critical|security|urgent|incident|exam/.test(n.type)
    ? 90
    : /reminder|starting|soon|join|break/.test(n.type)
      ? 70
      : /quiz|deadline|due|correction|dispute/.test(n.type)
        ? 65
        : /alert/.test(n.type)
          ? 60
          : 40;
  const why = [`type ${n.type} → ${b}`];
  const s = n.sessionId && ctx.db.t('sessions').get(n.sessionId);
  if (s) {
    const d = s.plannedStart - now;
    if (d > 0 && d < 3 * 3600000) {
      b += 20;
      why.push('class starts within 3 h +20');
    } else if (s.plannedEnd < now) {
      b -= 20;
      why.push('class already over −20');
    }
  }
  const ageH = (now - n.createdAt) / 3600000;
  const bonus = Math.min(10, ageH / 6);
  if (bonus >= 1) {
    b += bonus;
    why.push(`unread ${Math.round(ageH)} h +${round(bonus, 0)}`);
  }
  return { score: Math.max(0, Math.min(100, round(b, 0))), why };
};
export default rpt({
  id: 'notification-priority-ranker',
  code: 'B8-057',
  group: 'comms8',
  order: 1401,
  who: ['student', 'trainer', 'admin'],
  need: { need: 'any' },
  path: '/api/v1/b8/comms/priority',
  name: 'Notification priority ranker: what to read first',
  summary:
    'Unread notifications of the signed-in person are scored: 90 for cancellations, security and exams; 70 for reminders; 65 for quizzes and requests; 60 alerts; 40 otherwise. +20 when the related class starts within 3 hours, −20 when it is over, up to +10 for age. Notifications marked stale by the stale-notification expirer are left out.',
  cols: [
    { key: 'score', label: 'Priority' },
    { key: 'title', label: 'Notification' },
    { key: 'why', label: 'Why' },
  ],
  run(ctx, r) {
    const now = Date.now();
    const rows = ctx.db
      .t('notifications')
      .where(n => n.userId === r.user.id && !n.read && !n.stale)
      .map(n => {
        const p = priority(ctx, n, now);
        return { id: n.id, score: p.score, title: n.title, why: p.why.join('; ') };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 50);
    return { rows, summary: `${rows.length} unread notification(s) ranked.` };
  },
});
