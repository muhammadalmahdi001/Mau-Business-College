// B8-019: printable lateness notices (HTML, no external assets) for students late at least k of the last n classes; each issue is hashed and recorded.
import { letterhead, letterheadCentred } from '../../../lib/brand.js';
import { multi, sget, b8t, clamp } from '../../../lib/b8.js';
import crypto from 'node:crypto';
const esc = s =>
  String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export default multi({
  id: 'lateness-notice-builder',
  code: 'B8-019',
  group: 'attend8',
  order: 1105,
  name: 'Lateness notice builder: printable notices for chronically late students',
  summary:
    'A student is chronically late when marked late in at least k of the last n ended classes of the cohort (default 3 of 5). One HTML notice per student is built with the dates; the SHA-256 of each notice is stored so a reissue can be compared.',
  actions: [
    sget(
      'Build notices',
      '/api/v1/b8/attend/lateness-notices',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'name', label: 'Student' },
          { key: 'late', label: 'Late in window' },
          { key: 'sha256', label: 'SHA-256' },
        ],
        note: 'summary',
      },
      {
        fields: [
          { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
          { name: 'k', label: 'Late at least', type: 'number', default: 3, optional: true },
          { name: 'n', label: 'Of the last', type: 'number', default: 5, optional: true },
        ],
      },
    ),
  ],
  routes(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b8/attend/lateness-notices',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const cid = String(r.query.cohortId || '');
        if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
        ctx.kit.needCohort(r, cid);
        const k = clamp(r.query.k, 3, 1, 20),
          n = clamp(r.query.n, 5, 1, 30);
        const last = ctx.kit.endedSessions({ cohortId: cid }).slice(-n);
        const mx = ctx.kit.matrix({ cohortId: cid });
        const rows = [],
          html = [];
        const issued = b8t(ctx)('lateness_notices');
        for (const uid of ctx.kit.cohortUserIds(cid).filter(u => ctx.kit.user(u)?.role === 'student')) {
          const lates = last.filter(s => mx.status(s.id, uid) === 'late');
          if (lates.length < k) continue;
          const name = ctx.kit.userName(uid);
          const dates = lates.map(s =>
            new Date((s.actualStart || s.plannedStart) + 3 * 3600000).toISOString().slice(0, 10),
          );
          const doc = `<section style="page-break-after:always;font-family:sans-serif"><h2>Notice of repeated late arrival</h2><p>Student: <b>${esc(name)}</b></p><p>You were recorded late in ${lates.length} of the last ${last.length} live classes of ${esc(cid)}: ${dates.join(', ')}.</p><p>Please join before the class start time. Contact your trainer if a technical problem is the cause.</p></section>`;
          const sha = crypto.createHash('sha256').update(doc).digest('hex');
          const prev = issued.find(x => x.userId === uid && x.cohortId === cid && x.sha256 === sha);
          if (!prev) issued.insert({ userId: uid, cohortId: cid, sha256: sha, by: r.user.id });
          rows.push({ name, late: lates.length, sha256: sha });
          html.push(doc);
        }
        return {
          rows,
          html: `<!doctype html><meta charset="utf-8"><title>Lateness notices</title>${letterhead('Lateness notices')}${html.join('')}`,
          summary: `${rows.length} notice(s) over the last ${last.length} class(es).`,
        };
      },
    );
  },
});
