// B4-096: gathers every audit-ledger event that shares a correlation id into one ordered trace.
import { svc, get, tbl, F } from '../../../lib/b4.js';
export default svc({
  id: 'correlation-trace',
  code: 'B4-096',
  group: 'platform2',
  order: 345,
  who: ['admin', 'auditor'],
  name: 'Correlation trace: all ledger events of one request/operation in order',
  summary:
    'Give a correlation id (returned in the x-correlation-id header or found on a ledger event) and the tool lists all ledger events carrying it, in sequence, with actor, type and session. Used to reconstruct what one action caused. Each lookup is itself audited.',
  actions: [
    get(
      'Trace',
      '/api/v1/b4/platform/trace',
      tbl('events', 'seq|Seq', 'ts|When|time', 'type|Event', 'actorId|Actor', 'sessionId|Session'),
      { fields: [{ name: 'correlationId', label: 'Correlation id', type: 'text' }] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b4/platform/trace', { need: 'any', roles: ['admin', 'auditor'] }, r => {
      const b = ctx.validate(r.query, { correlationId: 'str:4..80' });
      const ev = ctx.audit.read().filter(e => e.correlationId === b.correlationId);
      ctx.kit.audit('b4.trace.viewed', { events: ev.length }, { actorId: r.user.id, actorRole: r.user.role });
      return {
        events: ev
          .slice(0, 300)
          .map(e => ({ seq: e.seq, ts: e.ts, type: e.type, actorId: e.actorId, sessionId: e.sessionId })),
        found: ev.length,
      };
    });
  },
});
