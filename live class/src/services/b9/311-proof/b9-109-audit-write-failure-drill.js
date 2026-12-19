// B9-109: if the ledger cannot be written, a state-changing action must fail and leave no change behind (LC-581).
import { drillSvc, drillLive, drillEnd, tokenFor, selfCall } from '../../../lib/b9.js';
export default drillSvc({
  id: 'audit-write-failure-drill',
  code: 'B9-109',
  order: 2109,
  path: '/api/v1/b9/proof/audit-write-failure',
  closes: {
    'LC-581': [
      'P',
      'Write failure simulated by replacing the append function; a full disk under the real ledger file is not exercised',
    ],
  },
  name: 'Audit-write failure drill: no evidence, no action',
  summary:
    'The ledger’s append function is replaced for a moment by one that throws (as a full disk would). A teacher then tries to create a quiz in a drill class over HTTP. The request must fail with a server-side error, and the quiz table must not have gained a row. The original function is always restored, and one normal creation afterwards must succeed again, proving the system recovers.',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: [], title: 'DRILL audit failure' });
    const tr = tokenFor(ctx, 'TR001');
    const orig = ctx.audit.append;
    const body = {
      title: 'Drill audit failure quiz',
      questions: [
        {
          text: 'Q?',
          type: 'single',
          options: [
            { id: 'o1', text: 'A' },
            { id: 'o2', text: 'B' },
          ],
          correct: ['o1'],
          points: 1,
        },
      ],
    };
    const n0 = ctx.db.t('quizzes').count(x => x.sessionId === d.session.id);
    try {
      ctx.audit.append = () => {
        throw new Error('simulated_ledger_write_failure');
      };
      const bad = await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${d.session.id}/quizzes`, body);
      ctx.audit.append = orig;
      chk('action fails when the ledger cannot be written', '>= 500', bad.status, bad.status >= 500);
      const n1 = ctx.db.t('quizzes').count(x => x.sessionId === d.session.id);
      chk('no quiz row remains from the failed action', n0, n1, n1 === n0);
      const ok = await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${d.session.id}/quizzes`, body);
      chk('the same action works once the ledger is back', 201, ok.status, ok.status === 201);
    } finally {
      ctx.audit.append = orig;
      drillEnd(ctx, d.session.id);
    }
  },
});
