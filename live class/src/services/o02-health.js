import fs from 'node:fs';
export default {
  id: 'service-health',
  order: 65,
  codes: {
    'LC-546': ['B', 'Health-check endpoint'],
    'LC-547': ['B', 'Readiness check (store + ledger writable)'],
    'LC-499': ['B', 'Service health and capacity metrics for admins'],
    'LC-550': ['P', 'Error counters by status for monitoring', 'No external error-tracking service'],
    'LC-551': [
      'P',
      'Configurable resource limits (participants, upload size, rate limits)',
      'No CPU/memory limits',
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/health', { public: true }, () => ({
      status: 'ok',
      uptimeSec: Math.round(process.uptime()),
    }));
    ctx.route('GET', '/api/v1/ready', { public: true }, () => {
      try {
        fs.accessSync(ctx.audit.file, fs.constants.W_OK);
        ctx.db.t('kv').all();
      } catch {
        throw new ctx.HttpError(503, 'not_ready');
      }
      return { ready: true, services: ctx.services.length };
    });
    ctx.route('GET', '/api/v1/admin/metrics', { need: 'admin' }, () => {
      const live = ctx.db.t('sessions').where(s => ['live', 'paused', 'open'].includes(s.status));
      return {
        http: ctx.metrics,
        liveSessions: live.length,
        seatsInUse: live.reduce((a, s) => a + ctx.seats.occupied(s.id), 0),
        streams: [...ctx.rt.clients.values()].reduce((a, s) => a + s.size, 0),
        memoryMb: Math.round(process.memoryUsage().rss / 1048576),
        ledgerSeq: ctx.audit.tip().seq,
      };
    });
  },
};
