// B7-013: twenty-five students press “join” at the same instant on a class with a 21-seat limit; the drill proves no more than 21 seats are ever taken.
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
} from '../../../lib/b7.js';
export default svc({
  id: 'seat-race-drill',
  code: 'B7-013',
  closes: {
    'LC-570': [
      'P',
      'Admission races load-tested with real simultaneous requests; reconnection races are not',
    ],
    'LC-005': [
      'P',
      'Race-safe admission is now measured with real concurrent requests (single process only)',
    ],
    'LC-087': ['P', 'Seat counts verified under simultaneous joins; multi-instance locking is not built'],
  },
  group: 'drill7',
  order: 820,
  who: ['admin'],
  name: 'Seat-race drill: 25 simultaneous joins against the 21-person limit',
  summary:
    'Creates a clearly named drill class (lead already seated), then fires one join request per student at once over HTTP. Passes only if exactly 20 students are admitted, 5 are refused with session_full, and the membership table never holds more than 21 occupied seats. The class is cancelled afterwards.',
  actions: [
    act(
      'run',
      'Run the drill',
      'POST',
      '/api/v1/b7/drill/seat-race',
      { type: 'table', rows: 'rows', cols: drillCols, note: 'verdict' },
      { who: ['admin'], confirm: 'Create a synthetic class and join 25 demo students at once?' },
    ),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b7/drill/seat-race', { need: 'admin' }, async r => {
      drillGuard(ctx);
      const t0 = Date.now();
      const ids = Array.from({ length: 25 }, (_, i) => 'ST' + String(i + 1).padStart(3, '0'));
      const d = drillLive(ctx, { students: [], title: 'DRILL seat race' });
      const toks = ids.map(e => tokenFor(ctx, e));
      const rows = [];
      try {
        const res = await Promise.all(
          toks.map((t, i) =>
            t
              ? selfCall(ctx, t, 'POST', `/api/v1/sessions/${d.session.id}/join`, { ackRecording: true })
              : { status: 0 },
          ),
        );
        const ok = res.filter(x => x.status === 200 && x.body?.state !== 'waiting').length,
          full = res.filter(x => x.status === 409 && x.body?.error === 'session_full').length,
          other = res.length - ok - full;
        const occupied = ctx.seats.occupied(d.session.id);
        const dup = new Set(
          ctx.db
            .t('memberships')
            .where(m => m.sessionId === d.session.id && ctx.seats.HOLD.includes(m.state))
            .map(m => m.userId),
        ).size;
        rows.push(
          checkRow('students admitted', 20, ok, ok === 20),
          checkRow('refused with session_full', 5, full, full === 5),
          checkRow('unexpected answers', 0, other, other === 0),
          checkRow('occupied seats (incl. lead)', '<= 21', occupied, occupied <= 21),
          checkRow('distinct people holding seats', occupied, dup, dup === occupied),
        );
      } finally {
        drillEnd(ctx, d.session.id);
      }
      const out = drillSummary(rows);
      saveDrill(ctx, 'seat-race', r, out, Date.now() - t0);
      return out;
    });
  },
});
