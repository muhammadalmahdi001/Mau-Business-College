// B5-099: autonomous: background jobs that ended in a failed or dead state, grouped by job name, with an alert when failures pile up.
import { autoUi } from '../../../core/kit.js';
const DEF = { alertAt: 3 };
const LIVE = new Set(['queued', 'running', 'done', 'completed', 'succeeded']);
export default {
  id: 'job-failure-watch',
  order: 465,
  group: 'platform3',
  codes: { 'B5-099': ['B', 'Job failure watch: dead or failed background jobs grouped by name'] },
  ui: autoUi('job-failure-watch', {
    title: 'Job failure watch',
    who: ['admin'],
    summary:
      'Every 5 minutes: jobs whose status is not queued, running or done are counted per job name with attempts and the oldest failure. When a name reaches the alert threshold one alert per name per hour is raised so a broken e-mail, backup or export job is noticed.',
    def: DEF,
    labels: { alertAt: 'Alert at failures' },
    rows: 'failed',
    cols: [
      { key: 'name', label: 'Job' },
      { key: 'failed', label: 'Failed' },
      { key: 'attempts', label: 'Attempts (sum)' },
      { key: 'oldestAt', label: 'Oldest', fmt: 'time' },
    ],
  }),
  init(ctx) {
    const find = () => {
      const by = new Map();
      for (const j of ctx.db.t('jobs').where(j => !LIVE.has(j.status))) {
        const x = by.get(j.name) || { name: j.name, failed: 0, attempts: 0, oldestAt: j.createdAt };
        x.failed++;
        x.attempts += j.attempts || 0;
        x.oldestAt = Math.min(x.oldestAt, j.createdAt);
        by.set(j.name, x);
      }
      return [...by.values()].sort((a, b) => b.failed - a.failed);
    };
    ctx.kit.auto('job-failure-watch', DEF, {
      ranges: { alertAt: '1..10000' },
      title: 'Job failure watch',
      every: [
        300000,
        c => {
          let n = 0;
          for (const x of find())
            if (x.failed >= c.alertAt) {
              const a = ctx.kit.alert({
                kind: 'jobs.failing',
                severity: 'warn',
                key: 'b5jobs:' + x.name,
                ttlMs: 3600000,
                text: `${x.failed} “${x.name}” jobs are in a failed state (${x.attempts} attempts in total).`,
              });
              if (!a.duplicate) n++;
            }
          return { alerted: n, names: find().length };
        },
      ],
      extra: () => ({ failed: find() }),
    });
  },
};
