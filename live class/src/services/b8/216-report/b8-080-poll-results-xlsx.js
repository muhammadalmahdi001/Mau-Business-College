// B8-080: a poll’s results as a real .xlsx workbook: option counts, and per-student answers only when the poll is not anonymous.
import { multi, sget } from '../../../lib/b8.js';
export default multi({
  id: 'poll-results-xlsx',
  code: 'B8-080',
  group: 'report8',
  order: 1510,
  scope: 'session',
  who: ['teaching'],
  name: 'Poll results workbook: option counts and, if not anonymous, who answered what',
  summary:
    'An Excel workbook with sheet “Counts” (option, count, share) and, for polls that are not anonymous, sheet “Answers” (student, choice or text, correct, score). Anonymous polls never get an Answers sheet. Built by the platform’s own xlsx writer, so it opens in Excel, LibreOffice and Google Sheets.',
  actions: [
    sget(
      'Download .xlsx',
      '/api/v1/sessions/:sid/polls/:pid/b8/results.xlsx',
      { type: 'download', file: 'poll.xlsx' },
      { who: ['teaching'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/polls/:pid/b8/results.xlsx', { need: 'teaching' }, r => {
      const p = ctx.db.t('polls').get(r.params.pid);
      if (!p || p.sessionId !== r.session.id) throw new ctx.HttpError(404, 'poll_not_found');
      const rs = ctx.db.t('poll_responses').where(x => x.pollId === p.id);
      const counts = (p.options || []).map(o => {
        const n = rs.filter(x => (x.choices || []).includes(o.id)).length;
        return { option: o.text, count: n, share: rs.length ? Math.round((1000 * n) / rs.length) / 10 : 0 };
      });
      const sheets = [
        {
          name: 'Counts',
          cols: [
            { key: 'option', label: 'Option' },
            { key: 'count', label: 'Count' },
            { key: 'share', label: 'Share %' },
          ],
          rows: counts,
        },
      ];
      if (!p.anonymous)
        sheets.push({
          name: 'Answers',
          cols: [
            { key: 'student', label: 'Student' },
            { key: 'answer', label: 'Answer' },
            { key: 'score', label: 'Score' },
          ],
          rows: rs.map(x => ({
            student: ctx.kit.userName(x.userId),
            answer:
              p.type === 'short'
                ? String(x.answer || '')
                : (x.choices || [])
                    .map(id => (p.options || []).find(o => o.id === id)?.text || id)
                    .join('; '),
            score: x.score ?? '',
          })),
        });
      ctx.kit.audit(
        'report.exported',
        { report: 'poll8.xlsx', pollId: p.id, anonymous: !!p.anonymous },
        { sessionId: r.session.id, actorId: r.user.id, actorRole: r.access?.relation || r.user.role },
      );
      return {
        __raw: {
          body: ctx.b3.xlsx.build(sheets),
          headers: {
            'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'content-disposition': `attachment; filename="poll-${p.id}.xlsx"`,
          },
        },
      };
    });
  },
});
