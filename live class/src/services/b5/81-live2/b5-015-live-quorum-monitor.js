// B5-015: live quorum: active students ÷ rostered students against a threshold, so the lead knows whether to start, wait or reschedule.
import { svc, get, kv, lib } from '../../../lib/b5.js';
export default svc({
  id: 'live-quorum-monitor',
  code: 'B5-015',
  group: 'live2',
  scope: 'session',
  order: 320,
  who: ['staff'],
  name: 'Live quorum monitor: active students vs roster against a threshold',
  summary:
    'Counts students currently active in the room and divides by the rostered students for this class (cohort enrolment plus anyone admitted). “Met” when the share reaches the threshold (default 60%).',
  actions: [
    get('Quorum', '/api/v1/sessions/:sid/b5/quorum', kv(), {
      auto: true,
      fields: [{ name: 'th', label: 'Threshold %', type: 'number', default: 60, optional: true }],
    }),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route('GET', '/api/v1/sessions/:sid/b5/quorum', { need: 'staff' }, r => {
      const th = D.int(r.query.th, 60, 1, 100);
      const roster = ctx.kit.rosterOf(r.session).filter(u => ctx.db.t('users').get(u)?.role === 'student');
      const active = ctx.kit.membersOf(
        r.session.id,
        m => m.role === 'student' && m.state === 'active',
      ).length;
      const pct = roster.length ? Math.round((1000 * active) / roster.length) / 10 : null;
      return {
        roster: roster.length,
        active,
        pct,
        threshold: th,
        met: pct !== null && pct >= th,
        needed: Math.max(0, Math.ceil((roster.length * th) / 100) - active),
      };
    });
  },
});
