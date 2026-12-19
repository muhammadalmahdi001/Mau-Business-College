// B7-015: 20 students join a drill class and each sends a burst of requests; latency percentiles and errors are measured against limits.
import {
  svc,
  act,
  tbl,
  drillGuard,
  drillLive,
  drillEnd,
  checkRow,
  drillCols,
  drillSummary,
  saveDrill,
  tokenFor,
  selfCall,
  quantile,
  F,
} from '../../../lib/b7.js';
export default svc({
  id: 'load-ramp-drill',
  code: 'B7-015',
  closes: {
    'LC-572': ['P', 'A full 21-person class exercised with real requests; real media is not involved'],
  },
  group: 'drill7',
  order: 822,
  who: ['admin'],
  name: 'Load-ramp drill: a full class of students sending real requests, latency and errors measured',
  summary:
    'Seats 20 demo students directly, then in rounds each student reads the seat count, posts a chat message and reads the room state, all at once. Reports requests made, errors, and the median, 95th percentile and slowest response, and compares them with the limits you set. The drill class is cancelled afterwards.',
  actions: [
    act(
      'run',
      'Run the drill',
      'POST',
      '/api/v1/b7/drill/load-ramp',
      { type: 'table', rows: 'rows', cols: drillCols, note: 'verdict' },
      {
        who: ['admin'],
        fields: [F.num('rounds', 'Rounds', 3), F.num('p95LimitMs', 'p95 limit (ms)', 1500)],
        confirm: 'Run a synthetic load test against this server?',
      },
    ),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b7/drill/load-ramp', { need: 'admin' }, async r => {
      drillGuard(ctx);
      const b = ctx.validate(r.body, { rounds: 'int:1..10?', p95LimitMs: 'int:100..20000?' });
      const rounds = b.rounds || 3,
        lim = b.p95LimitMs || 1500;
      const t0 = Date.now();
      const ids = Array.from({ length: 20 }, (_, i) => 'ST' + String(i + 1).padStart(3, '0'));
      const d = drillLive(ctx, { students: ids, title: 'DRILL load' });
      const toks = ids.map(e => tokenFor(ctx, e));
      const lat = [];
      let errors = 0,
        n = 0;
      const rows = [];
      try {
        for (let k = 0; k < rounds; k++) {
          const batch = [];
          toks.forEach((t, i) => {
            batch.push(
              selfCall(ctx, t, 'GET', `/api/v1/sessions/${d.session.id}/seats`),
              selfCall(ctx, t, 'POST', `/api/v1/sessions/${d.session.id}/chat`, {
                text: `drill message ${k}-${i}`,
              }),
              selfCall(ctx, t, 'GET', `/api/v1/sessions/${d.session.id}`),
            );
          });
          for (const x of await Promise.all(batch)) {
            n++;
            lat.push(x.ms);
            if (x.status >= 400) errors++;
          }
        }
        const p50 = Math.round(quantile(lat, 0.5)),
          p95 = Math.round(quantile(lat, 0.95)),
          max = Math.max(...lat);
        rows.push(
          checkRow('requests made', rounds * 60, n, n === rounds * 60),
          checkRow('error responses', 0, errors, errors === 0),
          checkRow('median response (ms)', 'info', p50, true),
          checkRow('95th percentile (ms)', '<= ' + lim, p95, p95 <= lim),
          checkRow('slowest response (ms)', 'info', max, true),
        );
      } finally {
        drillEnd(ctx, d.session.id);
      }
      const o = drillSummary(rows);
      saveDrill(ctx, 'load-ramp', r, o, Date.now() - t0);
      return o;
    });
  },
});
