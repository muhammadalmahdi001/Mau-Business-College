// B5-077: class policies whose values contradict each other or the class length (late-join window longer than the class, absurd capacity, negative grace).
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'policy-sanity-check',
  code: 'B5-077',
  group: 'quality2',
  order: 408,
  who: ['admin'],
  name: 'Policy sanity check: contradictory class policy values',
  summary:
    'Flags participant limits under 2 or over 500, late-join minutes longer than the planned class, grace minutes larger than the late window, negative early-entry values, auto-close under 1 minute and retention under 30 days. Each row says which rule failed.',
  actions: [
    get(
      'Scan',
      '/api/v1/b5/quality/policy-sanity',
      tbl('rows', 'title|Class', 'cohortId|Cohort', 'problem|Problem'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/quality/policy-sanity', { need: 'admin' }, r => {
      const rows = [];
      for (const k of ctx.db.t('classes').all()) {
        const p = k.policy || {};
        const s = ctx.db.t('sessions').find(x => x.classId === k.id);
        const len = s ? (s.plannedEnd - s.plannedStart) / 60000 : null;
        const add = x => rows.push({ title: k.title, cohortId: k.cohortId, problem: x });
        if (p.maxParticipants < 2 || p.maxParticipants > 500) add(`participant limit ${p.maxParticipants}`);
        if (len && p.lateMin > len)
          add(`late-join ${p.lateMin} min exceeds class length ${Math.round(len)} min`);
        if (p.graceMin > p.lateMin) add(`grace ${p.graceMin} exceeds late window ${p.lateMin}`);
        if (p.earlyMin < 0 || p.staffEarlyMin < 0) add('negative early-entry minutes');
        if (p.autoClose && p.autoCloseMin < 1) add('auto-close under 1 minute');
        if (p.retentionDays < 30) add(`retention only ${p.retentionDays} days`);
      }
      return { rows, count: rows.length };
    });
  },
});
