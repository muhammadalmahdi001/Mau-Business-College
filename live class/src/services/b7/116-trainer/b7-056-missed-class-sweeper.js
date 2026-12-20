// B7-056: a scheduled class that nobody started is closed as “not held”, the cohort is told, and make-up slots are suggested to the lead.
import { autoSvc, b7t, nairobi } from '../../../lib/b7.js';
export default autoSvc({
  id: 'missed-class-sweeper',
  code: 'B7-056',
  group: 'trainer7',
  order: 877,
  name: 'Missed-class sweeper: classes nobody started are closed as not held, with make-up slots suggested',
  who: ['trainer', 'admin'],
  summary:
    'A class still scheduled or open after its planned end plus the grace period and with no start time is moved to cancelled with reason “not_held” and marked as missed. Enrolled students and staff are notified, administrators get one alert, and the lead is sent up to three make-up slots ranked by the cohort’s own attendance history.',
  def: { graceMin: 30 },
  labels: { graceMin: 'Grace after planned end (minutes)' },
  ranges: { graceMin: '5..720' },
  everyMs: 300000,
  rows: 'log',
  cols: [
    { key: 'at', label: 'When', fmt: 'time' },
    { key: 'title', label: 'Class' },
    { key: 'planned', label: 'Planned' },
    { key: 'slots', label: 'Make-up suggestions' },
  ],
  run(ctx, cfg) {
    const L = b7t(ctx)('missed');
    let n = 0;
    for (const s of ctx.db
      .t('sessions')
      .where(
        s =>
          ['scheduled', 'open'].includes(s.status) &&
          !s.actualStart &&
          !s.drill &&
          s.plannedEnd + cfg.graceMin * 60000 < Date.now(),
      )) {
      const c = ctx.db.t('classes').get(s.classId);
      if (!c) continue;
      ctx.sm.transition(s, 'cancelled', { force: true, actor: 'system', reason: 'not_held' });
      ctx.db.t('sessions').update(s.id, { missed: true });
      let slots = [];
      try {
        slots =
          ctx.b7?.suggestSlots?.({
            cohortId: c.cohortId,
            leadId: c.leadId,
            durationMin: Math.round((s.plannedEnd - s.plannedStart) / 60000),
            limit: 3,
          }) || [];
      } catch {}
      const fmt = t => nairobi(t).toISOString().slice(0, 16).replace('T', ' ');
      ctx.notify(ctx.audienceOf(s, c), {
        type: 'session.cancelled',
        sessionId: s.id,
        vars: { title: c.title },
        dedupeKey: 'b7missed:' + s.id,
      });
      ctx.notify([c.leadId], {
        type: 'class.missed',
        sessionId: s.id,
        title: 'Class was not held',
        body: `${c.title} (${fmt(s.plannedStart)}) never started. Suggested make-up: ${slots.map(x => fmt(x.start) + ' (' + x.expectedAttendancePct + '% expected)').join('; ') || 'none found in two weeks'}.`,
        dedupeKey: 'b7missedlead:' + s.id,
      });
      ctx.kit.alert({
        kind: 'class.not_held',
        severity: 'warning',
        key: 'b7nh:' + s.id,
        text: `${c.title} was not held (planned ${fmt(s.plannedStart)}).`,
        audience: 'admins',
        ttlMs: 86400000,
      });
      L.insert({
        at: Date.now(),
        sessionId: s.id,
        title: c.title,
        planned: fmt(s.plannedStart),
        slots: slots.length,
      });
      n++;
    }
    return { closed: n };
  },
  extra: ctx => ({
    log: b7t(ctx)('missed')
      .all()
      .sort((a, b) => b.at - a.at)
      .slice(0, 50),
  }),
});
