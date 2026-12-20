// B7-055: a class left paused is flagged to the lead and, after a longer wait, ended with a recorded reason.
import { autoSvc } from '../../../lib/b7.js';
export default autoSvc({
  id: 'paused-class-watchdog',
  code: 'B7-055',
  group: 'trainer7',
  order: 876,
  name: 'Paused-class watchdog: alert when a class stays paused, end it if it is clearly abandoned',
  who: ['trainer', 'admin'],
  summary:
    'Pause time comes from the state history. After the warning time the lead gets one alert; after the end time the class is ended with reason “paused_too_long” (attendance, recordings and notices follow the normal end-of-class path). Both times are adjustable.',
  def: { warnMin: 15, endMin: 45 },
  labels: { warnMin: 'Warn after (minutes)', endMin: 'End after (minutes)' },
  ranges: { warnMin: '1..240', endMin: '5..480' },
  everyMs: 60000,
  rows: 'paused',
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'pausedMin', label: 'Paused (min)' },
    { key: 'action', label: 'Action' },
  ],
  init(ctx) {
    ctx.b7 = ctx.b7 || {};
    ctx.b7.pausedList = cfg => list(ctx, cfg);
  },
  run(ctx, cfg) {
    let warned = 0,
      ended = 0;
    for (const x of list(ctx, cfg)) {
      const s = ctx.db.t('sessions').get(x.sessionId);
      if (x.pausedMin >= cfg.endMin) {
        ctx.sm.transition(s, 'ended', { actor: 'system', reason: 'paused_too_long' });
        ended++;
      } else if (x.pausedMin >= cfg.warnMin) {
        const a = ctx.kit.alert({
          kind: 'class.paused_long',
          severity: 'warning',
          sessionId: s.id,
          key: 'b7pause:' + s.id,
          ttlMs: 20 * 60000,
          text: `This class has been paused for ${x.pausedMin} minutes. Resume it or end it; it will be ended automatically after ${cfg.endMin} minutes.`,
        });
        if (!a.duplicate) warned++;
      }
    }
    return { warned, ended };
  },
  extra: (ctx, cfg) => ({ paused: list(ctx, cfg) }),
});
function list(ctx, cfg) {
  return ctx.db
    .t('sessions')
    .where(s => s.status === 'paused')
    .map(s => {
      const since =
        ctx.db
          .t('sm_history')
          .where(h => h.sessionId === s.id && h.to === 'paused')
          .sort((a, b) => b.ts - a.ts)[0]?.ts || s.actualStart;
      const m = Math.round((Date.now() - since) / 60000);
      return {
        sessionId: s.id,
        title: ctx.kit.cls(s)?.title,
        pausedMin: m,
        action: m >= cfg.endMin ? 'end' : m >= cfg.warnMin ? 'warn' : 'wait',
      };
    });
}
