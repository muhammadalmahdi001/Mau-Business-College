// B7-048: students with several spaced-review questions due are sent one nudge a day.
import { autoSvc, b7t, nairobi } from '../../../lib/b7.js';
export default autoSvc({
  id: 'review-due-nudger',
  code: 'B7-048',
  group: 'student7',
  order: 865,
  name: 'Review-due nudger: one daily nudge when spaced-review questions are waiting',
  who: ['trainer', 'admin'],
  summary:
    'The spaced-review schedule (SM-2) already knows which missed questions are due. After the set hour, every student with at least N due questions gets one notification with the count, once per student per day; students who become eligible later in the day are nudged on the next check. Students with fewer, or already nudged that day, are skipped.',
  def: { minDue: 5, hour: 17 },
  labels: { minDue: 'Minimum due questions', hour: 'Hour of day (Nairobi)' },
  ranges: { minDue: '1..200', hour: '0..23' },
  everyMs: 1800000,
  rows: 'log',
  cols: [
    { key: 'day', label: 'Day' },
    { key: 'nudged', label: 'Students nudged' },
    { key: 'dueTotal', label: 'Questions due' },
  ],
  run(ctx, cfg) {
    const L = b7t(ctx)('review_nudges');
    const n = nairobi(Date.now());
    const day = n.toISOString().slice(0, 10);
    if (n.getUTCHours() < cfg.hour) return { skipped: 'too_early' };
    const due = new Map();
    for (const x of ctx.db.t('b4_review').where(x => x.due <= Date.now()))
      due.set(x.userId, (due.get(x.userId) || 0) + 1);
    const todo = [...due].filter(
      ([uid, c]) => c >= cfg.minDue && !L.find(r => r.day === day && r.userId === uid),
    );
    for (const [uid, c] of todo) {
      ctx.notify([uid], {
        type: 'review.due',
        title: 'Questions to review',
        body: `${c} questions are due for review. Ten minutes now keeps them in memory.`,
        dedupeKey: `b7rev:${day}:${uid}`,
      });
      L.insert({ day, userId: uid, due: c });
    }
    const cut = new Date(Date.now() + 3 * 3600000 - 14 * 86400000).toISOString().slice(0, 10);
    for (const x of L.where(r => r.day < cut)) L.remove(x.id);
    return { nudged: todo.length };
  },
  extra: ctx => {
    const by = {};
    for (const r of b7t(ctx)('review_nudges').all()) {
      const b = by[r.day] || (by[r.day] = { day: r.day, nudged: 0, dueTotal: 0 });
      b.nudged++;
      b.dueTotal += r.due;
    }
    return {
      log: Object.values(by)
        .sort((a, b) => b.day.localeCompare(a.day))
        .slice(0, 30),
    };
  },
});
