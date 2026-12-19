// B7-011: at 06:30 Nairobi time one operations brief is composed from the store and sent to administrators.
import { autoSvc, b7t, nairobi, DAY_MS, pct } from '../../../lib/b7.js';
export const compose = (ctx, now = Date.now()) => {
  const T = n => ctx.db.t(n);
  const dayStart = Math.floor((now + 3 * 3600000) / DAY_MS) * DAY_MS - 3 * 3600000;
  const yStart = dayStart - DAY_MS;
  const today = T('sessions').where(
    s =>
      s.plannedStart >= dayStart &&
      s.plannedStart < dayStart + DAY_MS &&
      !['cancelled', 'draft'].includes(s.status),
  );
  const yest = T('sessions').where(
    s => s.plannedStart >= yStart && s.plannedStart < dayStart && ['ended', 'archived'].includes(s.status),
  );
  let att = 0,
    cnt = 0;
  for (const s of yest)
    for (const a of T('attendance').where(x => x.sessionId === s.id)) {
      const st = ctx.kit.statusOf(a);
      if (ctx.kit.COUNTED.includes(st)) {
        cnt++;
        if (ctx.kit.ATTENDED.includes(st)) att++;
      }
    }
  return {
    day: nairobi(now).toISOString().slice(0, 10),
    classesToday: today.length,
    endedYesterday: yest.length,
    attendanceYesterdayPct: pct(att, cnt),
    openAlerts: T('b3_alerts').count(a => !a.ackAt),
    deadJobs: T('jobs').count(j => j.status === 'dead'),
    failedRecordings: T('recordings').count(r => ['failed', 'interrupted', 'incomplete'].includes(r.state)),
    serverErrors: ctx.metrics.errors,
    pendingCorrections: T('att_corrections').count(c => c.status === 'pending'),
    openIncidents: T('incidents').count(i => !['resolved', 'closed'].includes(i.status)),
  };
};
export default autoSvc({
  id: 'admin-daily-brief',
  code: 'B7-011',
  group: 'ops7',
  order: 810,
  name: 'Admin daily brief: one 06:30 message with classes, yesterday’s attendance, alerts, failed jobs and recordings',
  who: ['admin'],
  summary:
    'Composed once per Nairobi day after the set hour from live counts (today’s classes, yesterday’s attendance, unacknowledged alerts, dead jobs, failed recordings, pending corrections, open incidents) and sent to every active administrator as one notification. The brief is stored so it can be read again.',
  def: { hour: 6, minute: 30 },
  labels: { hour: 'Hour (0-23, Nairobi)', minute: 'Minute' },
  ranges: { hour: '0..23', minute: '0..59' },
  everyMs: 600000,
  rows: 'briefs',
  cols: [
    { key: 'day', label: 'Day' },
    { key: 'classesToday', label: 'Classes' },
    { key: 'attendanceYesterdayPct', label: 'Att. yesterday %' },
    { key: 'openAlerts', label: 'Alerts' },
    { key: 'deadJobs', label: 'Dead jobs' },
    { key: 'failedRecordings', label: 'Bad recordings' },
  ],
  run(ctx, cfg) {
    const T = b7t(ctx)('briefs');
    const n = nairobi(Date.now());
    const day = n.toISOString().slice(0, 10);
    if (T.find(b => b.day === day)) return { skipped: 'already_sent' };
    if (n.getUTCHours() * 60 + n.getUTCMinutes() < cfg.hour * 60 + cfg.minute)
      return { skipped: 'too_early' };
    const b = compose(ctx);
    T.insert(b);
    const ids = ctx.kit.adminIds();
    ctx.notify(ids, {
      type: 'ops.brief',
      title: 'Daily operations brief ' + day,
      body: `${b.classesToday} class(es) today; yesterday attendance ${b.attendanceYesterdayPct ?? 'n/a'}%; ${b.openAlerts} open alert(s); ${b.deadJobs} dead job(s); ${b.failedRecordings} problem recording(s); ${b.pendingCorrections} pending correction(s).`,
      dedupeKey: 'brief:' + day,
    });
    for (const x of T.all()
      .sort((a, c) => c.createdAt - a.createdAt)
      .slice(60))
      T.remove(x.id);
    return { sent: ids.length, day };
  },
  extra: ctx => ({
    briefs: b7t(ctx)('briefs')
      .all()
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 14),
    preview: compose(ctx),
  }),
});
