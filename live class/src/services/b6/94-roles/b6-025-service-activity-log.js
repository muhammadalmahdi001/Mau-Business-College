// B6-025: machine accounts report heartbeats and job results to their own route; the log is kept apart from human activity and each report is also written to the ledger as a “service” actor.
import { svc, get, tbl, F, act, kv } from '../../../lib/b6.js';
export default svc({
  id: 'service-activity-log',
  code: 'B6-025',
  group: 'roles6',
  order: 633,
  who: ['admin', 'auditor'],
  name: 'Service activity log: machine reports logged separately from people',
  closes: { 'LC-007': ['B', 'Machine activity is recorded under a separate actor role'] },
  summary:
    'Workers post heartbeats and results with their service token. The list shows each worker’s last heartbeat and flags any that went silent for longer than its expected interval.',
  actions: [
    get(
      'Workers',
      '/api/v1/b6/service/activity',
      tbl('rows', 'name|Worker', 'lastBeat|Last heartbeat|time', 'reports|Reports', 'silent|Silent|bool'),
      { auto: true, fields: [F.num('silentMin', 'Silent after (minutes)', 10)] },
    ),
  ],
  init(ctx) {
    const L = () => ctx.db.t('b6_service_log');
    ctx.route('POST', '/api/v1/b6/service/report', { public: true }, r => {
      const id =
        ctx.b6service?.verify(r, 'heartbeat') ||
        ctx.b6service?.verify(r, 'job.report') ||
        ctx.b6service?.verify(r, 'recording.report');
      if (!id) throw new ctx.HttpError(401, 'service_token_invalid');
      const b = ctx.validate(r.body, {
        kind: 'enum:heartbeat|job|recording',
        ok: 'bool?',
        note: 'str:0..300?',
      });
      L().insert({
        serviceId: id.id,
        name: id.name,
        kind: b.kind,
        ok: b.ok !== false,
        note: b.note || '',
        ts: Date.now(),
      });
      ctx.audit.append({
        type: 'service.' + b.kind,
        actorId: id.id,
        actorRole: 'service',
        payload: { name: id.name, ok: b.ok !== false },
      });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/b6/service/activity', { need: 'any', roles: ['admin', 'auditor'] }, r => {
      const m = Number(r.query.silentMin) || 10;
      const by = new Map();
      for (const x of L().all()) {
        const e = by.get(x.serviceId) || { name: x.name, lastBeat: 0, reports: 0 };
        e.reports++;
        if (x.kind === 'heartbeat') e.lastBeat = Math.max(e.lastBeat, x.ts);
        by.set(x.serviceId, e);
      }
      return { rows: [...by.values()].map(e => ({ ...e, silent: Date.now() - e.lastBeat > m * 60000 })) };
    });
  },
});
