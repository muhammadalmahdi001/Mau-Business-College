// B3-149: looks inside the job queue: counts by job name and status, age of the oldest waiting job, retry-heavy jobs, last-hour throughput; alerts admins when the queue is stuck.
import { autoUi } from '../../../core/kit.js';
const DEF = { stuckAfterMin: 10, deadAlertAt: 3 };
export default {
  id: 'job-queue-insights',
  order: 201.5,
  group: 'platform',
  codes: {
    'B3-149': [
      'B',
      'Job-queue insights: per-name status counts, oldest wait, retries, throughput, stuck/dead alerts',
    ],
  },
  ui: autoUi('job-queue-insights', {
    title: 'Job queue',
    summary:
      'Stuck = a job due to run for longer than the limit without starting. Dead jobs have exhausted 5 attempts (retry them from the failed-jobs list). Throughput counts jobs finished in the last hour.',
    def: DEF,
    labels: { stuckAfterMin: 'Stuck after (min)', deadAlertAt: 'Alert at this many dead jobs' },
    who: ['admin'],
    rows: 'byName',
    cols: [
      { key: 'name', label: 'Job' },
      { key: 'queued', label: 'Queued' },
      { key: 'running', label: 'Running' },
      { key: 'done', label: 'Done' },
      { key: 'dead', label: 'Dead' },
      { key: 'oldestWaitS', label: 'Oldest wait (s)' },
      { key: 'doneLastHour', label: 'Done last hour' },
    ],
  }),
  init(ctx) {
    const stats = () => {
      const by = new Map();
      const now = Date.now();
      for (const j of ctx.db.t('jobs').all()) {
        const e = by.get(j.name) || {
          name: j.name,
          queued: 0,
          running: 0,
          done: 0,
          dead: 0,
          oldestWaitS: 0,
          doneLastHour: 0,
        };
        e[j.status] = (e[j.status] || 0) + 1;
        if (j.status === 'queued' && j.runAt <= now)
          e.oldestWaitS = Math.max(e.oldestWaitS, Math.round((now - j.runAt) / 1000));
        if (j.status === 'done' && j.doneAt > now - 3600000) e.doneLastHour++;
        by.set(j.name, e);
      }
      return [...by.values()];
    };
    ctx.kit.auto('job-queue-insights', DEF, {
      ranges: { stuckAfterMin: '1..240', deadAlertAt: '1..1000' },
      title: 'Job queue insights',
      every: [
        60000,
        c => {
          const s = stats();
          let n = 0;
          for (const e of s) {
            if (
              e.oldestWaitS > c.stuckAfterMin * 60 &&
              !ctx.kit.alert({
                kind: 'platform.jobs_stuck',
                key: 'jstuck:' + e.name + ':' + Math.floor(Date.now() / 900000),
                severity: 'high',
                audience: ctx.kit.adminIds(),
                ttlMs: 900000,
                text: `Job "${e.name}" has waited ${Math.round(e.oldestWaitS / 60)} min without running.`,
              }).duplicate
            )
              n++;
            if (
              e.dead >= c.deadAlertAt &&
              !ctx.kit.alert({
                kind: 'platform.jobs_dead',
                key: 'jdead:' + e.name + ':' + e.dead,
                severity: 'warn',
                audience: ctx.kit.adminIds(),
                ttlMs: 86400000,
                text: `${e.dead} dead "${e.name}" jobs need attention.`,
              }).duplicate
            )
              n++;
          }
          return { alerts: n };
        },
      ],
      extra: () => ({ byName: stats() }),
    });
  },
};
