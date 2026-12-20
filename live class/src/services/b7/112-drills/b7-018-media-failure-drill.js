// B7-018: a student reports repeated media failures through the real route; the drill checks the lead is alerted and the student is sent the checklist.
import {
  svc,
  act,
  drillGuard,
  drillLive,
  drillEnd,
  checkRow,
  drillCols,
  drillSummary,
  saveDrill,
  tokenFor,
  selfCall,
} from '../../../lib/b7.js';
export default svc({
  id: 'media-failure-drill',
  code: 'B7-018',
  group: 'drill7',
  order: 825,
  who: ['admin'],
  name: 'Media-failure drill: three failures from one student must alert the lead and send the checklist',
  summary:
    'Seats one demo student in a drill class, posts three “failed” media states as that student over HTTP, then reads the alert table and the student’s notifications. Passes when exactly one staff alert exists for that student, the student has the guidance notification, and a fourth failure does not raise a second alert.',
  actions: [
    act(
      'run',
      'Run the drill',
      'POST',
      '/api/v1/b7/drill/media-failure',
      { type: 'table', rows: 'rows', cols: drillCols, note: 'verdict' },
      { who: ['admin'] },
    ),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b7/drill/media-failure', { need: 'admin' }, async r => {
      drillGuard(ctx);
      const t0 = Date.now();
      const d = drillLive(ctx, { students: ['ST004'], title: 'DRILL media failure' });
      const tok = tokenFor(ctx, 'ST004');
      const rows = [];
      const st = d.students[0];
      try {
        for (let i = 0; i < 3; i++)
          await selfCall(ctx, tok, 'POST', `/api/v1/sessions/${d.session.id}/media/state`, {
            state: 'failed',
          });
        const alerts = () =>
          ctx.db.t('b3_alerts').where(a => a.sessionId === d.session.id && a.kind === 'media.device_failure');
        const n3 = alerts().length;
        const note = ctx.db
          .t('notifications')
          .count(n => n.userId === st.id && n.type === 'media.checklist' && n.sessionId === d.session.id);
        await selfCall(ctx, tok, 'POST', `/api/v1/sessions/${d.session.id}/media/state`, { state: 'failed' });
        const n4 = alerts().length;
        rows.push(
          checkRow('staff alert after the third failure', 1, n3, n3 === 1),
          checkRow('student guidance notification', 1, note, note === 1),
          checkRow('no second alert after a fourth failure', 1, n4, n4 === 1),
        );
      } finally {
        drillEnd(ctx, d.session.id);
      }
      const o = drillSummary(rows);
      saveDrill(ctx, 'media-failure', r, o, Date.now() - t0);
      return o;
    });
  },
});
