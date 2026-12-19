// B7-021: a chat post is sent twice with the same Idempotency-Key; the room must contain it once.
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
  selfCall,
} from '../../../lib/b7.js';
export default svc({
  id: 'idempotency-drill',
  code: 'B7-021',
  group: 'drill7',
  order: 828,
  who: ['admin'],
  name: 'Idempotency drill: a retried request with the same key must not repeat its effect',
  summary:
    'In a drill class a student sends the same chat message twice with one Idempotency-Key and once more with a new key. Passes when the room holds exactly two messages from the student and the replayed answer matches the first.',
  actions: [
    act(
      'run',
      'Run the drill',
      'POST',
      '/api/v1/b7/drill/idempotency',
      { type: 'table', rows: 'rows', cols: drillCols, note: 'verdict' },
      { who: ['admin'] },
    ),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b7/drill/idempotency', { need: 'admin' }, async r => {
      drillGuard(ctx);
      const t0 = Date.now();
      const d = drillLive(ctx, { students: ['ST006'], title: 'DRILL idempotency' });
      const tok = tokenFor(ctx, 'ST006');
      const u = d.students[0];
      const rows = [];
      const url = `/api/v1/sessions/${d.session.id}/chat`;
      try {
        const k = 'drill-' + Date.now();
        const a = await selfCall(
          ctx,
          tok,
          'POST',
          url,
          { text: 'idempotent hello' },
          { headers: { 'idempotency-key': k } },
        );
        const b = await selfCall(
          ctx,
          tok,
          'POST',
          url,
          { text: 'idempotent hello' },
          { headers: { 'idempotency-key': k } },
        );
        await selfCall(
          ctx,
          tok,
          'POST',
          url,
          { text: 'second message' },
          { headers: { 'idempotency-key': k + '-2' } },
        );
        const n = ctx.db
          .t('chat')
          .count(c => c.sessionId === d.session.id && c.userId === u.id && c.kind === 'msg');
        rows.push(
          checkRow(
            'both calls succeeded',
            '200 + 200',
            `${a.status} + ${b.status}`,
            a.status === 200 && b.status === 200,
          ),
          checkRow('messages stored', 2, n, n === 2),
          checkRow(
            'replay returns the first answer',
            'same id',
            a.body?.message?.id === b.body?.message?.id || a.body?.id === b.body?.id
              ? 'same id'
              : 'different',
            (a.body?.message?.id ?? a.body?.id) === (b.body?.message?.id ?? b.body?.id),
          ),
        );
      } finally {
        drillEnd(ctx, d.session.id);
      }
      const o = drillSummary(rows);
      saveDrill(ctx, 'idempotency', r, o, Date.now() - t0);
      return o;
    });
  },
});
