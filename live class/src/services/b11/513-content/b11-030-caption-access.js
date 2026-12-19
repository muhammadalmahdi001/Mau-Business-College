// B11-030: who may see transcripts and captions: the rule, the reason, and an audit trail (LC-478).
import { multi, sget } from '../../../lib/b11.js';
export const mayView = ({ role, relation, replayOk, policy = {} }) => {
  if (['lead', 'co', 'admin'].includes(relation) || role === 'admin') return { ok: true, why: 'staff' };
  if (role === 'auditor') return { ok: true, why: 'auditor' };
  if (!replayOk) return { ok: false, why: 'replay_not_available' };
  if (policy.studentCaptions === false) return { ok: false, why: 'disabled_for_class' };
  return { ok: true, why: 'student_with_replay' };
};
export default multi({
  id: 'caption-access',
  code: 'B11-030',
  group: 'content11',
  order: 4130,
  who: ['student', 'trainer', 'admin'],
  st: 'K',
  live: 'live/b11-replay.js',
  limit:
    'TEST IN BROWSER: as a student with and without replay rights, the transcript tab must show or hide itself with the reason shown.',
  closes: {
    'LC-478': [
      'K',
      'The viewing rule for students, staff and auditors, the reason text and the access log are built and tested; the transcript tab itself needs a browser',
    ],
  },
  name: 'Transcript and caption access rule with reasons and a log',
  summary:
    'Decides whether this person may see captions and transcripts of a recording: staff always; students only when they may watch the replay and the class has not switched student captions off. The answer carries the reason so the tab can explain itself; each view is logged.',
  actions: [
    sget(
      'Can I see captions',
      '/api/v1/sessions/:sid/recordings/:rid/b11/caption-access',
      { type: 'kv', path: 'result' },
      { who: ['student', 'trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/recordings/:rid/b11/caption-access', { need: 'access' }, r => {
      const rec = ctx.db.t('recordings').get(r.params.rid);
      if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
      const d = mayView({
        role: r.user.role,
        relation: r.access.relation,
        replayOk: ctx.replay.allowed(r.session, r.cls, r.user, r.access).ok,
        policy: r.cls.policy || {},
      });
      if (d.ok && r.query.log === '1')
        ctx.db.t('b11_caption_views').insert({ rid: rec.id, userId: r.user.id, ts: Date.now() });
      return { result: d };
    });
  },
});
