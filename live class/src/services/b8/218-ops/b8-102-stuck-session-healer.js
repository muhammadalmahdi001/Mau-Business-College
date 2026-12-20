// B8-102: sessions still open, live or paused long after their planned end are ended automatically as a backstop.
import { asvc, b8t } from '../../../lib/b8.js';
export default asvc({
  id: 'stuck-session-healer',
  code: 'B8-102',
  group: 'ops8',
  order: 1704,
  name: 'Stuck-session healer: ends sessions left running long past their planned end',
  who: ['admin'],
  everyMs: 300000,
  summary:
    'Sessions in open, live or paused state whose planned end passed more than N hours ago (default 3) are moved to ended with the reason “stuck_healed”, through the normal state machine so attendance and the ledger run as usual. This is the backstop behind the empty-room reaper and auto-close, which act earlier. Every healed session is listed.',
  def: { graceHours: 3, enabled: true },
  labels: { graceHours: 'Hours past planned end', enabled: 'Healer on' },
  ranges: { graceHours: '1..48' },
  rows: 'healed',
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'status', label: 'Was' },
    { key: 'hoursLate', label: 'Hours past end' },
    { key: 'at', label: 'Healed', fmt: 'time' },
  ],
  run(ctx, cfg) {
    if (!cfg.enabled) return { healed: 0 };
    const H = b8t(ctx)('healed');
    let n = 0;
    for (const s of ctx.db
      .t('sessions')
      .where(
        s =>
          ['open', 'live', 'paused'].includes(s.status) &&
          Date.now() - s.plannedEnd > cfg.graceHours * 3600000,
      )) {
      const was = s.status;
      try {
        ctx.sm.transition(s, 'ended', { reason: 'stuck_healed' });
        H.insert({
          sessionId: s.id,
          title: ctx.kit.cls(s)?.title || '',
          status: was,
          hoursLate: Math.round((Date.now() - s.plannedEnd) / 360000) / 10,
          at: Date.now(),
        });
        n++;
      } catch (e) {
        ctx.log.error('stuck_heal_failed', { id: s.id, msg: String(e.message) });
      }
    }
    return { healed: n };
  },
  extra: ctx => ({
    healed: b8t(ctx)('healed')
      .all()
      .sort((a, b) => b.at - a.at)
      .slice(0, 50),
  }),
});
