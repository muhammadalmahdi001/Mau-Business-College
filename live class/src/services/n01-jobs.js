export default {
  id: 'job-queue',
  order: 1.5,
  codes: {
    'LC-541': [
      'P',
      'Durable job queue (persisted, retry with backoff, dead-letter)',
      'Single-process poller; not a distributed queue',
    ],
    'LC-585': ['B', 'Recovery queue: unfinished jobs resume after restart'],
    'LC-358': ['B', 'Transient failures retried with exponential backoff'],
    'LC-501': ['B', 'Failed event-processing jobs visible to admins'],
    'LC-500': ['B', 'Failed recording jobs and recordings visible to admins'],
  },
  init(ctx) {
    const J = () => ctx.db.t('jobs');
    const handlers = {};
    ctx.jobs = {
      handle: (n, f) => {
        handlers[n] = f;
      },
      enqueue: (name, payload, o = {}) =>
        J().insert({
          name,
          payload,
          status: 'queued',
          attempts: 0,
          runAt: Date.now() + (o.delayMs || 0),
          key: o.key || null,
        }),
    };
    const tick = async () => {
      for (const j of J().where(j => j.status === 'queued' && j.runAt <= Date.now())) {
        J().update(j.id, { status: 'running' });
        try {
          await handlers[j.name](j.payload, j);
          J().update(j.id, { status: 'done', doneAt: Date.now() });
        } catch (e) {
          const a = j.attempts + 1;
          J().update(
            j.id,
            a >= 5
              ? { status: 'dead', attempts: a, error: String(e.message) }
              : {
                  status: 'queued',
                  attempts: a,
                  runAt: Date.now() + Math.min(300000, 2000 * 2 ** a),
                  error: String(e.message),
                },
          );
        }
      }
    };
    for (const j of J().where(j => j.status === 'running')) J().update(j.id, { status: 'queued' });
    const t = setInterval(tick, 1000);
    t.unref();
    ctx.timers.push(t);
    ctx.jobsTick = tick;
    ctx.route('GET', '/api/v1/admin/failed-jobs', { need: 'admin' }, () => ({
      jobs: J()
        .where(j => j.status === 'dead' || (j.status === 'queued' && j.attempts))
        .map(j => ({ id: j.id, name: j.name, status: j.status, attempts: j.attempts, error: j.error })),
      recordings: ctx.db
        .t('recordings')
        .where(x => ['failed', 'interrupted', 'incomplete'].includes(x.state))
        .map(x => ({
          id: x.id,
          sessionId: x.sessionId,
          state: x.state,
          failure: x.failure,
          missing: x.missing?.length,
        })),
    }));
    ctx.route('POST', '/api/v1/admin/jobs/:id/retry', { need: 'admin' }, r => {
      const j = J().get(r.params.id);
      if (!j || j.status !== 'dead') throw new ctx.HttpError(404, 'no_dead_job');
      J().update(j.id, { status: 'queued', attempts: 0, runAt: Date.now() });
      return { ok: true };
    });
  },
};
