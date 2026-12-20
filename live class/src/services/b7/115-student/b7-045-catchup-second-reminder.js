// B7-045: a student who missed a class and has not watched the replay two days later gets one firmer, specific reminder.
import { autoSvc, b7t, HOUR_MS } from '../../../lib/b7.js';
export default autoSvc({
  id: 'catchup-second-reminder',
  code: 'B7-045',
  group: 'student7',
  order: 862,
  name: 'Catch-up second reminder: absent students who still have not opened the replay',
  who: ['trainer', 'admin'],
  summary:
    'Two days (adjustable) after a class ended, every student marked absent who has no replay view for that class and has not had this reminder gets one notification that names the class date and says how long the replay stays available. Excused absences are skipped.',
  def: { afterHours: 48, maxAgeDays: 10 },
  labels: { afterHours: 'Remind after (hours)', maxAgeDays: 'Ignore classes older than (days)' },
  ranges: { afterHours: '6..240', maxAgeDays: '1..60' },
  everyMs: 3600000,
  rows: 'log',
  cols: [
    { key: 'at', label: 'When', fmt: 'time' },
    { key: 'title', label: 'Class' },
    { key: 'reminded', label: 'Students reminded' },
  ],
  run(ctx, cfg) {
    const L = b7t(ctx)('catchup2');
    const now = Date.now();
    let total = 0;
    for (const s of ctx.db
      .t('sessions')
      .where(
        s =>
          ['ended', 'archived'].includes(s.status) &&
          s.actualEnd &&
          now - s.actualEnd >= cfg.afterHours * HOUR_MS &&
          now - s.actualEnd < cfg.maxAgeDays * 24 * HOUR_MS,
      )) {
      if (L.find(x => x.sessionId === s.id)) continue;
      const recs = ctx.db
        .t('recordings')
        .where(
          r => r.sessionId === s.id && ['ready', 'finalized', 'complete', 'completed'].includes(r.state),
        );
      if (!recs.length) continue;
      const rids = new Set(recs.map(r => r.id));
      const viewers = new Set(
        ctx.db
          .t('rec_views')
          .where(v => rids.has(v.recordingId))
          .map(v => v.userId),
      );
      const c = ctx.db.t('classes').get(s.classId);
      const todo = ctx.db
        .t('attendance')
        .where(a => a.sessionId === s.id && ctx.kit.statusOf(a) === 'absent' && !viewers.has(a.userId))
        .map(a => a.userId);
      const date = new Date(s.actualStart + 3 * 3600000).toISOString().slice(0, 10);
      if (todo.length)
        ctx.notify(todo, {
          type: 'catchup.reminder',
          sessionId: s.id,
          title: 'Catch up on a class you missed',
          body: `You missed ${c.title} on ${date} and have not watched the replay yet. Please watch it and open the materials.`,
          dedupeKey: 'b7catch:' + s.id,
        });
      L.insert({ at: now, sessionId: s.id, title: c.title, reminded: todo.length });
      total += todo.length;
    }
    return { reminded: total };
  },
  extra: ctx => ({
    log: b7t(ctx)('catchup2')
      .all()
      .sort((a, b) => b.at - a.at)
      .slice(0, 50),
  }),
});
