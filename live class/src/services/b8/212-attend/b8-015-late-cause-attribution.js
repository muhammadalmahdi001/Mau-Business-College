// B8-015: for each late student the likely cause is attributed by rule: device failure, lobby wait, poor network, otherwise unexplained.
import { rpt, round } from '../../../lib/b8.js';
export const causeOf = (ctx, s, a) => {
  const first = a.computed?.firstAdmittedAt;
  if (!first) return null;
  const lo = s.plannedStart - 15 * 60000;
  const ME = ctx.db
    .t('media_events')
    .where(e => e.sessionId === s.id && e.userId === a.userId && e.ts >= lo && e.ts <= first);
  if (ME.some(e => /fail|denied|error|notallowed|notfound/i.test(e.state)))
    return 'device or permission failure';
  const m = ctx.db.t('memberships').find(x => x.sessionId === s.id && x.userId === a.userId);
  if (m?.joinedAt && m?.admittedAt && m.admittedAt - m.joinedAt > 3 * 60000) return 'waited in the lobby';
  const Q = ctx.db
    .t('quality')
    .where(q => q.sessionId === s.id && q.userId === a.userId && q.ts <= first + 5 * 60000);
  if (
    ctx.db
      .t('mevents')
      .where(
        e =>
          e.sessionId === s.id &&
          e.userId === a.userId &&
          e.type === 'disconnected' &&
          e.ts <= first + 5 * 60000,
      ).length ||
    Q.some(q => q.rttMs > 400 || q.lossPct > 5)
  )
    return 'poor network';
  return 'no recorded cause';
};
export default rpt({
  id: 'late-cause-attribution',
  code: 'B8-015',
  group: 'attend8',
  order: 1101,
  scope: 'session',
  who: ['teaching'],
  path: '/api/v1/sessions/:sid/b8/late-causes',
  need: { need: 'teaching' },
  name: 'Late-cause attribution: why each late student arrived late, by rule',
  summary:
    'Rules in order: a camera/microphone failure or denial before joining; more than 3 minutes between asking to join and being admitted (lobby); a disconnect, round-trip over 400 ms or loss over 5% around joining; otherwise “no recorded cause”.',
  cols: [
    { key: 'name', label: 'Student' },
    { key: 'lateMin', label: 'Late (min)' },
    { key: 'cause', label: 'Likely cause' },
  ],
  run(ctx, r) {
    const rows = [];
    const counts = {};
    for (const a of ctx.kit.attendanceOf(r.session.id)) {
      if (ctx.kit.statusOf(a) !== 'late') continue;
      const cause = causeOf(ctx, r.session, a);
      rows.push({ name: ctx.kit.userName(a.userId), lateMin: ctx.kit.lateMin(r.session, a), cause });
      counts[cause] = (counts[cause] || 0) + 1;
    }
    return { rows, counts, summary: `${rows.length} late student(s).` };
  },
});
