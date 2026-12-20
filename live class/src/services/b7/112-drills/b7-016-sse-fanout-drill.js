// B7-016: twenty students hold real event streams open; one server message must reach every stream within a deadline.
import {
  svc,
  act,
  drillGuard,
  drillLive,
  drillEnd,
  checkRow,
  drillCols,
  drillSummary,
  saveDrill,
  tokenFor,
  quantile,
  F,
} from '../../../lib/b7.js';
export default svc({
  id: 'sse-fanout-drill',
  code: 'B7-016',
  closes: {
    'LC-545': [
      'P',
      'Fan-out of 20 real event streams measured; browsers and flaky networks are not involved',
    ],
  },
  group: 'drill7',
  order: 823,
  who: ['admin'],
  name: 'Event-stream fan-out drill: one broadcast must reach 20 open streams in time',
  summary:
    'Seats 20 students, opens one event stream per student over HTTP, publishes one marked message through the room hub, and records how long each stream took to see it. Passes when all 20 receive it within the limit. Streams and the drill class are closed afterwards.',
  actions: [
    act(
      'run',
      'Run the drill',
      'POST',
      '/api/v1/b7/drill/sse-fanout',
      { type: 'table', rows: 'rows', cols: drillCols, note: 'verdict' },
      { who: ['admin'], fields: [F.num('limitMs', 'Delivery limit (ms)', 2000)] },
    ),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b7/drill/sse-fanout', { need: 'admin' }, async r => {
      drillGuard(ctx);
      const b = ctx.validate(r.body, { limitMs: 'int:100..20000?' });
      const lim = b.limitMs || 2000;
      const t0 = Date.now();
      const ids = Array.from({ length: 20 }, (_, i) => 'ST' + String(i + 1).padStart(3, '0'));
      const d = drillLive(ctx, { students: ids, title: 'DRILL fanout' });
      const aborts = [];
      const rows = [];
      try {
        const got = await Promise.all(
          ids.map(async e => {
            const ac = new AbortController();
            aborts.push(ac);
            const res = await fetch(`http://127.0.0.1:${ctx.port}/api/v1/sessions/${d.session.id}/events`, {
              headers: { authorization: 'Bearer ' + tokenFor(ctx, e) },
              signal: ac.signal,
            });
            if (res.status !== 200) return { open: false, status: res.status };
            const reader = res.body.getReader();
            let buf = '';
            const dec = new TextDecoder();
            return {
              open: true,
              wait: (async () => {
                for (;;) {
                  const { value, done } = await reader.read();
                  if (done) return null;
                  buf += dec.decode(value);
                  if (buf.includes('drill.ping')) return Date.now();
                }
              })(),
            };
          }),
        );
        const opened = got.filter(x => x.open).length;
        await new Promise(ok => setTimeout(ok, 300));
        const sentAt = Date.now();
        ctx.rt.publish(d.session.id, 'drill.ping', { mark: 'b7-016' });
        const times = await Promise.all(
          got
            .filter(x => x.open)
            .map(x => Promise.race([x.wait, new Promise(ok => setTimeout(() => ok(null), lim + 500))])),
        );
        const lat = times.filter(Boolean).map(t => t - sentAt);
        const p95 = lat.length ? Math.round(quantile(lat, 0.95)) : null;
        rows.push(
          checkRow('streams opened', 20, opened, opened === 20),
          checkRow('streams that received the broadcast', opened, lat.length, lat.length === opened),
          checkRow('95th percentile delivery (ms)', '<= ' + lim, p95 ?? 'none', p95 !== null && p95 <= lim),
          checkRow('slowest delivery (ms)', 'info', lat.length ? Math.max(...lat) : 'none', true),
        );
      } finally {
        for (const a of aborts)
          try {
            a.abort();
          } catch {}
        drillEnd(ctx, d.session.id);
      }
      const o = drillSummary(rows);
      saveDrill(ctx, 'sse-fanout', r, o, Date.now() - t0);
      return o;
    });
  },
});
