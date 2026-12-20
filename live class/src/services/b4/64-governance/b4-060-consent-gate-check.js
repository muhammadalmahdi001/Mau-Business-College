// B4-060: before or during recording, shows which present students have not acknowledged the recording notice.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'consent-gate-check',
  code: 'B4-060',
  group: 'governance',
  order: 290,
  scope: 'session',
  who: ['staff'],
  name: 'Recording consent gate check: who in the room has not acknowledged the notice',
  summary:
    'Compares students currently admitted with recording-notice acknowledgements for this class. Ready = every present student has acknowledged. Otherwise it lists who is missing and says whether recording is already running, so the lead can pause or wait. It decides nothing automatically.',
  actions: [
    get(
      'Check consent',
      '/api/v1/sessions/:sid/b4/consent-gate',
      tbl('missing', 'name|Student not yet acknowledged'),
      { auto: true, note: 'verdict' },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b4/consent-gate', { need: 'staff' }, r => {
      const sid = r.session.id;
      const ack = new Set(
        ctx.db
          .t('consents')
          .where(c => c.sessionId === sid && c.kind === 'acknowledgement')
          .map(c => c.userId),
      );
      const present = ctx.kit.membersOf(sid, m => m.role === 'student' && m.state === 'active');
      const missing = present.filter(m => !ack.has(m.userId));
      const recording = ctx.db.t('recordings').count(x => x.sessionId === sid && x.state === 'recording') > 0;
      return {
        present: present.length,
        acknowledged: present.length - missing.length,
        ready: !missing.length,
        recording,
        missing: missing.map(m => ({ name: m.displayName })),
        verdict: !present.length
          ? 'No students present.'
          : !missing.length
            ? 'Everyone present has acknowledged the notice.'
            : `${missing.length} of ${present.length} present students have not acknowledged the recording notice${recording ? ' and recording is already running' : ''}.`,
      };
    });
  },
});
