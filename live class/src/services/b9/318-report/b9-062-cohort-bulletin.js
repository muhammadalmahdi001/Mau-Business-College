// B9-062: a one-page HTML bulletin for a cohort: this week’s and next week’s classes, attendance reminder, outstanding quizzes.
import { letterhead, letterheadCentred } from '../../../lib/brand.js';
import { docSvc, needCohortId, esc, lp, nowOf } from '../../../lib/b9.js';
export default docSvc({
  id: 'cohort-bulletin',
  code: 'B9-062',
  order: 2062,
  path: '/api/v1/b9/reports/bulletin',
  file: 'bulletin.html',
  name: 'Cohort bulletin: a weekly one-pager to print or paste into the portal',
  summary:
    'Lists the cohort’s classes in the next 14 days (day, time, class, trainer), the cohort’s attendance for its last 5 classes, and quizzes closed in the last 7 days. Plain HTML with inline styles, no scripts, safe to paste anywhere.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  build(ctx, r) {
    const id = needCohortId(ctx, r),
      now = nowOf(r);
    const up = ctx.db
      .t('sessions')
      .where(
        s =>
          !['cancelled', 'archived', 'ended'].includes(s.status) &&
          ctx.kit.cls(s)?.cohortId === id &&
          s.plannedEnd > now &&
          s.plannedStart < now + 14 * 86400000,
      )
      .sort((a, b) => a.plannedStart - b.plannedStart);
    const M = ctx.kit.matrix({ cohortId: id });
    const last = M.sessions.slice(-5);
    const quizzes = ctx.db
      .t('quizzes')
      .where(
        q =>
          q.status === 'closed' &&
          ctx.kit.cls(ctx.db.t('sessions').get(q.sessionId) || {})?.cohortId === id &&
          q.createdAt > now - 7 * 86400000,
      );
    const li =
      up
        .map(
          s =>
            `<li>${lp(s.plannedStart).key} ${String(lp(s.plannedStart).hh).padStart(2, '0')}:${String(lp(s.plannedStart).mm).padStart(2, '0')} — ${esc(ctx.kit.cls(s).title)} (${esc(ctx.kit.userName(ctx.kit.leadIdOf(s)))})</li>`,
        )
        .join('') || '<li>No classes planned.</li>';
    const att =
      last
        .map(s => {
          const rec = ctx.kit.attendanceOf(s.id),
            p = rec.filter(a => ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a))).length;
          return `<li>${lp(s.actualStart || s.plannedStart).key}: ${p} of ${rec.length} present</li>`;
        })
        .join('') || '<li>No finished classes yet.</li>';
    return {
      body: `<!doctype html><meta charset="utf-8"><title>Bulletin ${esc(id)}</title><body style="font:15px system-ui;max-width:640px;margin:24px auto">${letterhead('Weekly bulletin')}<h1>${esc(id)} — weekly bulletin</h1><h2>Coming classes</h2><ul>${li}</ul><h2>Recent attendance</h2><ul>${att}</ul><h2>Quizzes closed this week</h2><p>${quizzes.length ? quizzes.map(q => esc(q.title)).join(', ') : 'None.'}</p><p style="color:#666">Generated ${lp(now).key}</p></body>`,
      summary: `${up.length} coming class(es), ${last.length} recent.`,
      facts: { coming: up.length },
    };
  },
});
