// B3-105: one-class report as a PDF: timing, attendance counts, polls/quizzes, questions, feedback averages and recordings, for filing or sharing with a department head.
export default {
  id: 'session-report-pdf',
  order: 170.2,
  group: 'reports',
  codes: {
    'B3-105': [
      'B',
      'Session report PDF: timing, attendance, polls, quizzes, questions, feedback, recordings',
    ],
  },
  closes: { 'LC-443': ['B', 'PDF export (attendance register and class report)'] },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Class report (PDF)',
    summary:
      'A one-to-two page summary of this class from recorded data only. Figures that were not captured (for example speaking time before activity recording was running) are left out, not estimated.',
    actions: [
      {
        id: 'pdf',
        label: 'Download PDF',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/report.pdf',
        fields: [],
        render: { type: 'download', file: 'class-report.pdf' },
      },
    ],
  },
  init(ctx) {
    const S = ctx.kit.stats;
    const f = ts => (ts ? new Date(ts).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '-');
    ctx.route('GET', '/api/v1/sessions/:sid/b3/report.pdf', { need: 'teaching' }, r => {
      const s = r.session,
        c = r.cls,
        sid = s.id;
      const att = ctx.kit.attendanceOf(sid);
      const cnt = {};
      for (const a of att) {
        const k = ctx.kit.statusOf(a);
        cnt[k] = (cnt[k] || 0) + 1;
      }
      const fb = ctx.db.t('feedback').where(x => x.sessionId === sid);
      const avg = k => (fb.length ? S.round(S.mean(fb.map(x => x[k]).filter(Number.isFinite)), 2) : '-');
      const quizzes = ctx.db
        .t('quizzes')
        .where(q => q.sessionId === sid && q.status !== 'draft')
        .map(q => {
          const at = ctx.db.t('quiz_attempts').where(a => a.quizId === q.id && a.submittedAt && a.max);
          return {
            title: q.title,
            n: at.length,
            avg: at.length ? S.round(S.mean(at.map(a => (a.score / a.max) * 100)), 1) + '%' : '-',
          };
        });
      const recs = ctx.db.t('recordings').where(x => x.sessionId === sid);
      const blocks = [
        { type: 'h', text: 'Timing' },
        {
          type: 'kv',
          pairs: [
            ['Cohort', c.cohortId],
            ['Lead trainer', ctx.kit.userName(ctx.kit.leadIdOf(s))],
            ['Planned', `${f(s.plannedStart)} to ${f(s.plannedEnd)}`],
            ['Actual', `${f(s.actualStart)} to ${f(s.actualEnd)}`],
            ['Status', s.status],
          ],
        },
        { type: 'h', text: 'Attendance' },
        {
          type: 'kv',
          pairs: Object.entries(cnt)
            .map(([k, v]) => [k, String(v)])
            .concat(att.length ? [] : [['records', 'none']]),
        },
        { type: 'h', text: 'Participation' },
        {
          type: 'kv',
          pairs: [
            [
              'Chat messages',
              String(ctx.db.t('chat').count(m => m.sessionId === sid && m.kind === 'msg' && !m.deleted)),
            ],
            ['Polls', String(ctx.db.t('polls').count(p => p.sessionId === sid))],
            ['Questions asked', String(ctx.db.t('questions').count(q => q.sessionId === sid))],
          ],
        },
        { type: 'h', text: 'Quizzes' },
        {
          type: 'table',
          cols: [
            { key: 'title', label: 'Quiz', w: 4 },
            { key: 'n', label: 'Attempts' },
            { key: 'avg', label: 'Average' },
          ],
          rows: quizzes,
        },
        { type: 'h', text: 'Feedback' },
        {
          type: 'kv',
          pairs: [
            ['Responses', String(fb.length)],
            ['Clarity (avg)', String(avg('clarity'))],
            ['Pace (avg)', String(avg('pace'))],
            ['Tech (avg)', String(avg('tech'))],
          ],
        },
        { type: 'h', text: 'Recordings' },
        {
          type: 'table',
          cols: [
            { key: 'id', label: 'Recording', w: 3 },
            { key: 'state', label: 'State' },
            { key: 'sha', label: 'SHA-256 (first 16)', w: 3 },
          ],
          rows: recs.map(x => ({ id: x.id, state: x.state, sha: (x.sha256 || '').slice(0, 16) })),
        },
      ];
      ctx.kit.audit(
        'report.exported',
        { report: 'session.pdf' },
        { sessionId: sid, actorId: r.user.id, actorRole: r.access.relation },
      );
      return {
        __raw: {
          body: ctx.b3.pdf.build({
            title: `Class report: ${c.title}`,
            subtitle: `Session ${sid}. Generated ${f(Date.now())} by ${r.user.name}.`,
            footer: 'Confidential',
            blocks,
          }),
          headers: {
            'content-type': 'application/pdf',
            'content-disposition': 'attachment; filename="class-report.pdf"',
          },
        },
      };
    });
  },
};
