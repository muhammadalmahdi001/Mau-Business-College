// B5-052: student activity per 10-minute slice of a class (chat, questions, poll answers, quiz submissions) showing when the room woke up or went quiet.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'class-energy-profile',
  code: 'B5-052',
  group: 'trainer',
  scope: 'session',
  order: 364,
  who: ['staff'],
  name: 'Class energy profile: student activity per 10-minute slice',
  summary:
    'Counts timestamped student actions in each 10-minute slice from the start: chat messages, questions, poll answers and quiz submissions. Names the quietest slice with students present, which is usually where the explanation ran too long.',
  actions: [
    get(
      'Profile',
      '/api/v1/sessions/:sid/b5/energy',
      tbl(
        'rows',
        'slice|Minutes in',
        'chat|Chat',
        'questions|Questions',
        'polls|Poll answers',
        'quizzes|Quiz submits',
        'total|Total',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = n => ctx.db.t(n);
    ctx.route('GET', '/api/v1/sessions/:sid/b5/energy', { need: 'staff' }, r => {
      const s = r.session,
        sid = s.id,
        t0 = s.actualStart || s.plannedStart,
        t1 = s.actualEnd || Date.now();
      const n = Math.max(1, Math.ceil((t1 - t0) / 600000));
      const rows = Array.from({ length: n }, (_, i) => ({
        slice: `${i * 10}–${i * 10 + 10}`,
        chat: 0,
        questions: 0,
        polls: 0,
        quizzes: 0,
        total: 0,
      }));
      const put = (ts, k) => {
        const i = Math.floor((ts - t0) / 600000);
        if (i >= 0 && i < n) {
          rows[i][k]++;
          rows[i].total++;
        }
      };
      for (const c of T('chat').where(
        c => c.sessionId === sid && c.role === 'student' && c.kind === 'msg' && !c.deleted,
      ))
        put(c.ts, 'chat');
      for (const q of T('questions').where(q => q.sessionId === sid)) put(q.createdAt, 'questions');
      for (const p of T('poll_responses').where(p => p.sessionId === sid && p.submittedAt))
        put(p.submittedAt, 'polls');
      for (const a of T('quiz_attempts').where(a => a.sessionId === sid && a.submittedAt))
        put(a.submittedAt, 'quizzes');
      const q = [...rows].sort((a, b) => a.total - b.total)[0];
      return { rows, quietestSlice: q?.slice ?? null, total: rows.reduce((a, x) => a + x.total, 0) };
    });
  },
});
