// B9-119: go-live gate: automated proofs must be fresh and passing, and an independent review must be recorded by a person; the gate never says “secure” on automation alone (LC-617, LC-618).
import { multi, sget, act, b9t, round } from '../../../lib/b9.js';
const CRITICAL = ['B9-093', 'B9-094', 'B9-095', 'B9-097', 'B9-098', 'B9-099', 'B9-112', 'B9-115', 'B9-117'];
const latest = (ctx, code) =>
  ctx.db
    .t('b7_drills')
    .where(x => x.kind === code)
    .sort((a, b) => b.at - a.at)[0];
export default multi({
  id: 'readiness-gate',
  code: 'B9-119',
  group: 'proof9',
  order: 2119,
  who: ['admin', 'auditor'],
  st: 'B',
  closes: {
    'LC-617': ['B', 'Critical automated proofs must be recent and passing before the gate opens'],
    'LC-618': [
      'B',
      'The gate also needs a recorded independent review (reviewer, scope, date, report hash); automation alone never opens it',
    ],
  },
  name: 'Readiness gate: automated proofs plus a recorded independent review',
  summary:
    'Reads the latest saved result of nine critical proofs (camera neutrality, biometric scan, secret exposure, CSRF, injection, evidence deletion, recording access, privileged abuse, write-route authorisation). Each must exist, have passed completely, and be no older than the chosen number of days (default 14). A person must also record an independent review: reviewer name and organisation, scope, date and the SHA-256 of the report. The verdict reads “automated checks pass, independent review recorded” only when both parts hold; otherwise it states exactly what is missing.',
  actions: [
    sget(
      'Gate status',
      '/api/v1/b9/proof/readiness',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'code', label: 'Proof' },
          { key: 'status', label: 'Status' },
          { key: 'ageDays', label: 'Age (days)' },
          { key: 'detail', label: 'Detail' },
        ],
        note: 'verdict',
      },
      {
        auto: true,
        who: ['admin', 'auditor'],
        fields: [
          { name: 'maxAgeDays', label: 'Max age (days)', type: 'number', default: 14, optional: true },
        ],
      },
    ),
    act(
      'review',
      'Record independent review',
      'POST',
      '/api/v1/b9/proof/readiness/review',
      { type: 'kv', path: 'result' },
      {
        who: ['auditor'],
        fields: [
          { name: 'reviewer', label: 'Reviewer and organisation', type: 'text' },
          { name: 'scope', label: 'Scope reviewed', type: 'text' },
          { name: 'reportSha256', label: 'Report SHA-256', type: 'text' },
        ],
        confirm: 'Record this independent review? It is written to the ledger.',
      },
    ),
  ],
  routes(ctx) {
    const R = () => b9t(ctx)('reviews');
    ctx.route('GET', '/api/v1/b9/proof/readiness', { need: 'any', roles: ['admin', 'auditor'] }, r => {
      const max = Math.max(1, Math.min(365, +r.query.maxAgeDays || 14)) * 86400000;
      const rows = CRITICAL.map(code => {
        const x = latest(ctx, code);
        if (!x) return { code, status: 'never run', ageDays: null, detail: 'run it from the Proof group' };
        const age = Date.now() - x.at,
          ok = x.failed === 0 && x.passed > 0;
        return {
          code,
          status: !ok ? 'FAILED' : age > max ? 'stale' : 'pass',
          ageDays: round(age / 86400000, 1),
          detail: `${x.passed} passed, ${x.failed} failed`,
        };
      });
      const auto = rows.every(x => x.status === 'pass');
      const rev = R()
        .all()
        .sort((a, b) => b.at - a.at)[0];
      const verdict =
        auto && rev
          ? `Automated checks pass; independent review recorded (${rev.reviewer}, ${new Date(rev.at).toISOString().slice(0, 10)}).`
          : `NOT READY: ${[auto ? null : `${rows.filter(x => x.status !== 'pass').length} automated proof(s) not passing/fresh`, rev ? null : 'no independent review recorded'].filter(Boolean).join('; ')}.`;
      return { rows, automated: auto, review: rev || null, verdict };
    });
    ctx.route('POST', '/api/v1/b9/proof/readiness/review', { need: 'auditor' }, r => {
      const b = ctx.validate(r.body, {
        reviewer: 'str:3..120',
        scope: 'str:10..400',
        reportSha256: 'str:64..64',
      });
      if (!/^[0-9a-f]{64}$/i.test(b.reportSha256))
        throw new ctx.HttpError(400, 'reportSha256_must_be_64_hex');
      const row = R().insert({ ...b, at: Date.now(), recordedBy: r.user.id });
      ctx.log.audit(
        r,
        'b9.independent_review_recorded',
        { reviewer: b.reviewer, reportSha256: b.reportSha256 },
        row.id,
      );
      return { result: row };
    });
  },
});
