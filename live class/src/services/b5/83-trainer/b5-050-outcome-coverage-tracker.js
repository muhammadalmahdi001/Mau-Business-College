// B5-050: for each class, which of its declared learning outcomes have actually been ticked as covered across its sessions.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'outcome-coverage-tracker',
  code: 'B5-050',
  group: 'trainer',
  order: 362,
  who: ['trainer', 'admin'],
  name: 'Outcome coverage tracker: declared outcomes vs outcomes ticked as covered',
  summary:
    'Reads the outcomes ticked at the end of each session and matches them (case-insensitive) to the class’s declared outcomes. Shows the percentage covered and names the outcomes not yet taught, so gaps are found before the assessment.',
  actions: [
    get(
      'Coverage',
      '/api/v1/b5/trainer/outcome-coverage',
      tbl(
        'rows',
        'title|Class',
        'cohortId|Cohort',
        'declared|Declared',
        'covered|Covered',
        'pct|Covered %',
        'missing|Not yet covered',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const nm = d =>
      String(typeof d === 'object' ? d.name || d.outcome || '' : d)
        .trim()
        .toLowerCase();
    ctx.route(
      'GET',
      '/api/v1/b5/trainer/outcome-coverage',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const rows = [];
        for (const k of ctx.db
          .t('classes')
          .where(
            k =>
              (r.user.role === 'admin' || k.leadId === r.user.id || k.coIds.includes(r.user.id)) &&
              (k.outcomes || []).length,
          )) {
          const done = new Set();
          for (const s of ctx.db.t('sessions').where(s => s.classId === k.id))
            for (const d of ctx.db.t('sstate').get(s.id + ':outcomes')?.v?.done || []) done.add(nm(d));
          const miss = k.outcomes.filter(o => !done.has(String(o).trim().toLowerCase()));
          rows.push({
            title: k.title,
            cohortId: k.cohortId,
            declared: k.outcomes.length,
            covered: k.outcomes.length - miss.length,
            pct: Math.round((1000 * (k.outcomes.length - miss.length)) / k.outcomes.length) / 10,
            missing: miss.join('; ') || '—',
          });
        }
        return { rows: rows.sort((a, b) => a.pct - b.pct) };
      },
    );
  },
});
