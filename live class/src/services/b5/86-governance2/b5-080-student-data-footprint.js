// B5-080: counts of every kind of record held about one student, with first and last activity, to scope a data-subject request before exporting.
import { svc, get, kv } from '../../../lib/b5.js';
export default svc({
  id: 'student-data-footprint',
  code: 'B5-080',
  group: 'governance2',
  order: 421,
  who: ['admin', 'auditor'],
  name: 'Student data footprint: what is held about one person',
  summary:
    'For a chosen student: number of attendance records, chat messages, questions, poll answers, quiz attempts, feedback entries, notifications, consents, recording views, disputes and corrections, plus the earliest and latest timestamp. Counts only — no content is shown.',
  actions: [
    get('Footprint', '/api/v1/b5/governance/footprint', kv(), {
      fields: [{ name: 'uid', label: 'Student', ref: 'students' }],
    }),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/governance/footprint', { need: 'any', roles: ['admin', 'auditor'] }, r => {
      const b = ctx.validate(r.query, { uid: 'str:1..64' });
      const u = ctx.db.t('users').get(b.uid);
      ctx.kit.need(u, 404, 'user_not_found');
      const T = n => ctx.db.t(n).where(x => x.userId === u.id);
      const sets = {
        attendance: T('attendance'),
        chat: T('chat'),
        questions: T('questions'),
        pollAnswers: T('poll_responses'),
        quizAttempts: T('quiz_attempts'),
        feedback: T('feedback'),
        notifications: T('notifications'),
        consents: T('consents'),
        recordingViews: T('rec_views'),
        disputes: T('disputes'),
        corrections: T('att_corrections'),
        memberships: T('memberships'),
      };
      const counts = {};
      let lo = Infinity,
        hi = 0;
      for (const [k, l] of Object.entries(sets)) {
        counts[k] = l.length;
        for (const x of l) {
          const t = x.ts || x.createdAt;
          if (t) {
            lo = Math.min(lo, t);
            hi = Math.max(hi, t);
          }
        }
      }
      return {
        student: { name: u.name, externalId: u.externalId },
        counts,
        totalRecords: Object.values(counts).reduce((a, x) => a + x, 0),
        firstActivity: Number.isFinite(lo) ? lo : null,
        lastActivity: hi || null,
      };
    });
  },
});
