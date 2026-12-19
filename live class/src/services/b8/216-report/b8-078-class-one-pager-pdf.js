// B8-078: one A4 page per session: numbers only (attendance, quizzes, polls, chat volume, questions, recording).
import { multi, sget, round, mean } from '../../../lib/b8.js';
export default multi({
  id: 'class-one-pager-pdf',
  code: 'B8-078',
  group: 'report8',
  order: 1508,
  scope: 'session',
  who: ['teaching'],
  name: 'Class one-pager PDF: the numbers of one session on a single page',
  summary:
    'A compact PDF of one ended or live session: attendance counts by status and rate, quiz attempts and average, poll count, chat messages, questions asked and answered, and the recording state with its hash prefix. Numbers only; names are not included, so it is safe to attach to a report.',
  actions: [
    sget(
      'One-pager PDF',
      '/api/v1/sessions/:sid/b8/one-pager.pdf',
      { type: 'download', file: 'one-pager.pdf' },
      { who: ['teaching'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b8/one-pager.pdf', { need: 'teaching' }, r => {
      const s = r.session,
        c = ctx.kit.cls(s),
        T = n => ctx.db.t(n);
      const cnt = {};
      for (const a of T('attendance').where(a => a.sessionId === s.id)) {
        const st = ctx.kit.statusOf(a);
        cnt[st] = (cnt[st] || 0) + 1;
      }
      const at = T('quiz_attempts')
        .where(a => a.sessionId === s.id && a.submittedAt && a.max)
        .map(a => (100 * a.score) / a.max);
      const rec = T('recordings').find(x => x.sessionId === s.id);
      const qs = T('questions').where(q => q.sessionId === s.id);
      const blocks = [
        {
          type: 'kv',
          pairs: [
            ['Cohort', c.cohortId],
            ['Status', s.status],
            ['Roster', String(ctx.kit.rosterOf(s).length)],
          ],
        },
        { type: 'h', text: 'Attendance' },
        {
          type: 'kv',
          pairs: Object.entries(cnt)
            .map(([k, v]) => [k, String(v)])
            .concat(Object.keys(cnt).length ? [] : [['records', 'none']]),
        },
        { type: 'h', text: 'Participation' },
        {
          type: 'kv',
          pairs: [
            ['Quiz attempts', String(at.length)],
            ['Quiz average', at.length ? round(mean(at), 1) + '%' : '-'],
            ['Polls', String(T('polls').count(p => p.sessionId === s.id))],
            [
              'Chat messages',
              String(T('chat').count(m => m.sessionId === s.id && m.kind === 'msg' && !m.deleted)),
            ],
            ['Questions asked', String(qs.length)],
            ['Questions answered', String(qs.filter(q => q.status === 'answered' || q.answeredAt).length)],
          ],
        },
        { type: 'h', text: 'Recording' },
        {
          type: 'kv',
          pairs: [
            ['State', rec?.state || 'none'],
            ['SHA-256', (rec?.sha256 || '').slice(0, 16) || '-'],
          ],
        },
      ];
      ctx.kit.audit(
        'report.exported',
        { report: 'one-pager8.pdf' },
        { sessionId: s.id, actorId: r.user.id, actorRole: r.access?.relation || r.user.role },
      );
      return {
        __raw: {
          body: ctx.b3.pdf.build({
            title: `One-pager: ${c.title}`,
            subtitle: `Session ${s.id}`,
            footer: 'Numbers only',
            blocks,
          }),
          headers: {
            'content-type': 'application/pdf',
            'content-disposition': 'attachment; filename="one-pager.pdf"',
          },
        },
      };
    });
  },
});
