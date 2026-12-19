// B4-064: for recent ended classes, checks the audit ledger actually contains the expected lifecycle events.
import { svc, get, tbl, F } from '../../../lib/b4.js';
export default svc({
  id: 'audit-coverage-checker',
  code: 'B4-064',
  group: 'governance',
  order: 294,
  who: ['admin', 'auditor'],
  name: 'Audit coverage checker: expected ledger events present for each ended class',
  summary:
    'For ended classes of the last N days it reads the ledger and checks that events of type session.live (start) and session.ended exist for the class. Missing events are listed so gaps in the audit trail are found before an audit does. It reads the whole ledger file, so it is bounded to 60 days and 200 classes.',
  actions: [
    get(
      'Check coverage',
      '/api/v1/b4/governance/audit-coverage',
      tbl('gaps', 'klass|Class', 'endedAt|Ended|time', 'missing|Missing events'),
      { fields: [F.num('days', 'Look back (days)', 14)], auto: true },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b4/governance/audit-coverage',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const b = ctx.validate(r.query, { days: 'int:1..60?' });
        const since = Date.now() - (b.days || 14) * 86400000;
        const sess = ctx.kit.endedSessions({ since }).slice(-200);
        const have = new Map();
        for (const e of ctx.audit.read())
          if (e.sessionId && /^session\./.test(e.type || ''))
            (have.get(e.sessionId) || have.set(e.sessionId, new Set()).get(e.sessionId)).add(e.type);
        const gaps = [];
        for (const s of sess) {
          const h = have.get(s.id) || new Set();
          const miss = ['session.live', 'session.ended'].filter(t => !h.has(t));
          if (miss.length)
            gaps.push({ klass: ctx.kit.cls(s)?.title, endedAt: s.actualEnd, missing: miss.join(', ') });
        }
        return {
          checked: sess.length,
          gaps,
          note: 'Seeded or imported history written without the state machine will show as gaps by design.',
        };
      },
    );
  },
});
