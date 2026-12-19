// B7-030: every class whose attendance was approved must have a matching event in the portal outbox that was delivered; the gaps are listed.
import { autoSvc, DAY_MS } from '../../../lib/b7.js';
export default autoSvc({
  id: 'attendance-delivery-auditor',
  code: 'B7-030',
  group: 'portal7',
  order: 837,
  name: 'Attendance delivery auditor: approved attendance with no delivered portal event',
  who: ['admin'],
  summary:
    'For each ended class in the look-back window whose attendance rows are final, finds the attendance.approved event in the portal outbox and its status. Reports classes with no event, an event still pending or retrying beyond the grace period, or a failed one. One alert summarises the gaps.',
  def: { lookbackDays: 14, graceMinutes: 30 },
  labels: { lookbackDays: 'Look back (days)', graceMinutes: 'Delivery grace (minutes)' },
  ranges: { lookbackDays: '1..120', graceMinutes: '1..1440' },
  everyMs: 1800000,
  rows: 'gaps',
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'endedAt', label: 'Ended', fmt: 'time' },
    { key: 'problem', label: 'Problem' },
    { key: 'status', label: 'Outbox status' },
  ],
  run(ctx, cfg) {
    const g = gaps(ctx, cfg);
    if (g.length)
      ctx.kit.alert({
        kind: 'portal.attendance_not_delivered',
        severity: 'warning',
        key: 'attdeliv',
        text: `${g.length} class(es) have attendance that did not reach the portal outbox correctly`,
        audience: 'admins',
        ttlMs: 3600000,
      });
    return { gaps: g.length };
  },
  extra: (ctx, cfg) => ({ gaps: gaps(ctx, cfg) }),
});
function gaps(ctx, cfg) {
  const now = Date.now();
  const out = [];
  const ev = ctx.db.t('portal_outbox').where(o => o.type === 'attendance.approved');
  for (const s of ctx.db
    .t('sessions')
    .where(
      s =>
        ['ended', 'archived'].includes(s.status) &&
        (s.actualEnd || 0) > now - cfg.lookbackDays * DAY_MS &&
        now - (s.actualEnd || 0) > cfg.graceMinutes * 60000,
    )) {
    const rows = ctx.db.t('attendance').where(a => a.sessionId === s.id);
    if (!rows.length || !rows.every(a => a.state === 'final')) continue;
    const e = ev.filter(o => o.payload?.sessionId === s.id);
    const title = ctx.db.t('classes').get(s.classId)?.title;
    if (!e.length)
      out.push({ sessionId: s.id, title, endedAt: s.actualEnd, problem: 'no outbox event', status: '—' });
    else if (!e.some(o => o.status === 'delivered'))
      out.push({
        sessionId: s.id,
        title,
        endedAt: s.actualEnd,
        problem: 'not delivered',
        status: e[e.length - 1].status,
      });
  }
  return out;
}
