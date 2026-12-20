// B4-049: re-queues background jobs that have been seen "running" across several scans (likely lost by a crashed handler).
import { autoUi } from '../../../core/kit.js';
const DEF = { stuckMin: 10 };
export default {
  id: 'stuck-job-reaper',
  order: 264,
  group: 'autopilot2',
  codes: {
    'B4-049': [
      'P',
      'Stuck-job reaper: jobs seen running longer than N minutes are re-queued',
      'job rows carry no start time, so “running since” is the first scan that saw it; a very slow but live handler could be run twice (handlers should be idempotent)',
    ],
  },
  ui: autoUi('stuck-job-reaper', {
    title: 'Stuck-job reaper',
    summary:
      'Remembers when each job was first observed in the running state. If it is still running after N minutes it is set back to queued with one more attempt counted, so work lost to a hung handler resumes. Dead-lettering still happens at 5 attempts.',
    def: DEF,
    labels: { stuckMin: 'Treat as stuck after (min)' },
    rows: 'running',
    cols: [
      { key: 'name', label: 'Job' },
      { key: 'runningMin', label: 'Running for (min)' },
      { key: 'attempts', label: 'Attempts' },
    ],
  }),
  init(ctx) {
    const seen = new Map();
    const J = () => ctx.db.t('jobs');
    ctx.kit.auto('stuck-job-reaper', DEF, {
      ranges: { stuckMin: '2..1440' },
      title: 'Stuck-job reaper',
      every: [
        60000,
        c => {
          const run = J().where(j => j.status === 'running');
          const ids = new Set(run.map(j => j.id));
          for (const k of [...seen.keys()]) if (!ids.has(k)) seen.delete(k);
          let reaped = 0;
          for (const j of run) {
            if (!seen.has(j.id)) {
              seen.set(j.id, Date.now());
              continue;
            }
            if (Date.now() - seen.get(j.id) >= c.stuckMin * 60000) {
              J().update(j.id, {
                status: 'queued',
                attempts: (j.attempts || 0) + 1,
                runAt: Date.now(),
                error: 'reaped_stuck',
              });
              ctx.kit.audit('b4.job.reaped', { job: j.name, id: j.id });
              seen.delete(j.id);
              reaped++;
            }
          }
          return { reaped, watching: seen.size };
        },
      ],
      extra: () => ({
        running: [...seen].map(([id, t]) => ({
          name: J().get(id)?.name,
          runningMin: Math.round((Date.now() - t) / 60000),
          attempts: J().get(id)?.attempts || 0,
        })),
      }),
    });
  },
};
