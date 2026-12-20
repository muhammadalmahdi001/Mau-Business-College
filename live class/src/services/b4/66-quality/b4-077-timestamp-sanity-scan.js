// B4-077: finds sessions whose times or status contradict each other.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'timestamp-sanity-scan',
  code: 'B4-077',
  group: 'quality',
  order: 313,
  who: ['admin'],
  name: 'Timestamp sanity scan: contradictory session times and statuses',
  summary:
    'Checks: planned end not after planned start, actual end before actual start, class longer than 12 hours, ended with no actual start, live with an actual end, scheduled/open whose planned end is already more than a day in the past. Lists every offending session with the rule.',
  actions: [
    get(
      'Scan',
      '/api/v1/b4/quality/timestamps',
      tbl('findings', 'id|Session', 'klass|Class', 'status|Status', 'rule|Rule'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b4/quality/timestamps', { need: 'admin' }, r => {
      const f = [];
      const now = Date.now();
      for (const s of ctx.db.t('sessions').all()) {
        const add = rule => f.push({ id: s.id, klass: ctx.kit.cls(s)?.title || '—', status: s.status, rule });
        if (s.plannedEnd <= s.plannedStart) add('planned end not after planned start');
        if (s.actualStart && s.actualEnd && s.actualEnd < s.actualStart)
          add('actual end before actual start');
        if (s.actualStart && s.actualEnd && s.actualEnd - s.actualStart > 12 * 3600000)
          add('class longer than 12 hours');
        if (s.status === 'ended' && !s.actualStart) add('ended with no actual start');
        if (['live', 'paused'].includes(s.status) && s.actualEnd) add('live but has an actual end');
        if (['scheduled', 'open'].includes(s.status) && s.plannedEnd < now - 86400000)
          add('still scheduled/open a day after planned end');
      }
      return { checked: ctx.db.t('sessions').count(), findings: f.slice(0, 300), total: f.length };
    });
  },
});
