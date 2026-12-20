// B8-073: one self-contained HTML closing report per cohort: classes held vs planned, attendance, quiz bands, feedback.
import { letterhead, letterheadCentred } from '../../../lib/brand.js';
import { multi, sget, mean, round } from '../../../lib/b8.js';
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const closing = (ctx, cid, from, to) => {
  const ss = ctx.db
    .t('sessions')
    .where(s => ctx.kit.cls(s)?.cohortId === cid && s.plannedStart >= from && s.plannedStart < to);
  const held = ss.filter(s => ['ended', 'archived'].includes(s.status)).length,
    cancelled = ss.filter(s => s.status === 'cancelled').length;
  const M = ctx.kit.matrix({ cohortId: cid });
  const inRange = M.sessions.filter(s => s.plannedStart >= from && s.plannedStart < to);
  const rates = M.students.map(u => M.rate(u, inRange).pct).filter(x => x !== null);
  const ids = new Set(ss.map(s => s.id));
  const at = ctx.db
    .t('quiz_attempts')
    .where(a => ids.has(a.sessionId) && a.submittedAt && a.max)
    .map(a => (100 * a.score) / a.max);
  const bands = {
    '≥70': at.filter(x => x >= 70).length,
    '50–69': at.filter(x => x >= 50 && x < 70).length,
    '<50': at.filter(x => x < 50).length,
  };
  const fb = ctx.db.t('feedback').where(f => ids.has(f.sessionId));
  return {
    cohortId: cid,
    planned: ss.length,
    held,
    cancelled,
    students: M.students.length,
    attendanceAvg: rates.length ? round(mean(rates), 1) : null,
    attendanceBelow75: rates.filter(x => x < 75).length,
    quizAttempts: at.length,
    quizAvg: at.length ? round(mean(at), 1) : null,
    bands,
    feedbackResponses: fb.length,
    incidents: ctx.db
      .t('b3_alerts')
      .count(a => a.cohortId === cid && a.createdAt >= from && a.createdAt < to),
  };
};
export default multi({
  id: 'term-closing-report',
  code: 'B8-073',
  group: 'report8',
  order: 1503,
  name: 'Term closing report: one printable HTML page per cohort',
  summary:
    'For a cohort and date range (YYYY-MM-DD to YYYY-MM-DD, at most 400 days): classes planned, held and cancelled; mean attendance of the students and how many are below 75%; quiz attempts, average and bands (70+, 50–69, below 50); feedback responses; alerts raised. One HTML page with inline styles only and no external assets.',
  actions: [
    sget(
      'Closing report',
      '/api/v1/b8/reports/closing',
      { type: 'kv', path: 'report' },
      {
        fields: [
          { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
          { name: 'from', label: 'From (YYYY-MM-DD)', type: 'text' },
          { name: 'to', label: 'To (YYYY-MM-DD)', type: 'text' },
        ],
      },
    ),
    sget(
      'Open HTML',
      '/api/v1/b8/reports/closing.html',
      { type: 'download', file: 'closing.html' },
      {
        fields: [
          { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
          { name: 'from', label: 'From (YYYY-MM-DD)', type: 'text' },
          { name: 'to', label: 'To (YYYY-MM-DD)', type: 'text' },
        ],
      },
    ),
  ],
  routes(ctx) {
    const get = r => {
      const cid = String(r.query.cohortId || ''),
        D = /^\d{4}-\d{2}-\d{2}$/;
      if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
      ctx.kit.needCohort(r, cid);
      if (!D.test(r.query.from || '') || !D.test(r.query.to || ''))
        throw new ctx.HttpError(400, 'dates_must_be_YYYY-MM-DD');
      const from = Date.parse(r.query.from + 'T00:00:00+03:00'),
        to = Date.parse(r.query.to + 'T00:00:00+03:00') + 86400000;
      if (!(to > from) || to - from > 400 * 86400000) throw new ctx.HttpError(400, 'bad_range');
      return closing(ctx, cid, from, to);
    };
    ctx.route('GET', '/api/v1/b8/reports/closing', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const c = get(r);
      return {
        report: {
          ...c,
          bands: Object.entries(c.bands)
            .map(([k, v]) => `${k}: ${v}`)
            .join(', '),
        },
      };
    });
    ctx.route('GET', '/api/v1/b8/reports/closing.html', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const c = get(r);
      const row = (k, v) => `<tr><th>${esc(k)}</th><td>${esc(v ?? '–')}</td></tr>`;
      const html = `<!doctype html><meta charset="utf-8"><title>Closing report ${esc(c.cohortId)}</title><style>body{font:15px system-ui,sans-serif;max-width:640px;margin:2rem auto;padding:0 1rem}th{text-align:left;padding:.3rem 1rem .3rem 0;font-weight:600}td{padding:.3rem 0}h1{font-size:1.3rem}</style>${letterhead('Term closing report')}<h1>Closing report: ${esc(c.cohortId)}</h1><p>${esc(r.query.from)} to ${esc(r.query.to)}</p><table>${row('Classes planned', c.planned)}${row('Classes held', c.held)}${row('Classes cancelled', c.cancelled)}${row('Students', c.students)}${row('Mean attendance %', c.attendanceAvg)}${row('Students below 75%', c.attendanceBelow75)}${row('Quiz attempts', c.quizAttempts)}${row('Quiz average %', c.quizAvg)}${row(
        'Quiz bands',
        Object.entries(c.bands)
          .map(([k, v]) => `${k}: ${v}`)
          .join(', '),
      )}${row('Feedback responses', c.feedbackResponses)}${row('Alerts raised', c.incidents)}</table>`;
      ctx.kit.audit(
        'report.exported',
        { report: 'closing8.html', cohortId: c.cohortId },
        { actorId: r.user.id, actorRole: r.user.role },
      );
      return {
        __raw: {
          body: html,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'content-disposition': `attachment; filename="closing-${c.cohortId}.html"`,
          },
        },
      };
    });
  },
});
