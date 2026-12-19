// B5-102: builds the grade/attendance payload for a cohort, compares it with the last payload that was committed and returns only the students whose numbers changed, with a checksum.
import crypto from 'node:crypto';
import { svc, act, kv, F, lib, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'incremental-grade-passback',
  code: 'B5-102',
  group: 'integration3',
  order: 480,
  st: 'P',
  who: ['admin'],
  name: 'Incremental grade passback: only students whose numbers changed',
  limit:
    'The delta and checksum are computed and the committed snapshot is stored; actually sending the delta to the real college portal and its grade schema was not verified (only the local demo portal exists).',
  summary:
    'Preview computes per-student attendance % and mean quiz % (external id, no names) and compares with the last committed snapshot; Commit stores the new snapshot, writes the audit ledger and returns the checksum so the portal can confirm it received the same bytes. Running preview twice with no new data returns zero changes.',
  actions: [
    act('preview', 'Preview changes', 'GET', '/api/v1/b5/integration/passback/preview', kv(), {
      fields: [F.cohort({})],
    }),
    act('commit', 'Commit snapshot', 'POST', '/api/v1/b5/integration/passback/commit', kv(), {
      fields: [F.cohort({})],
      confirm: 'Store this snapshot as the last sent version?',
    }),
  ],
  init(ctx) {
    const D = lib(ctx);
    const K = c => 'b5pass:' + c;
    const build = co => {
      const M = ctx.kit.matrix({ cohortId: co });
      const Q = D.quizPct(M.sessions.map(s => s.id));
      const items = M.students
        .map(u => {
          const x = M.rate(u),
            q = Q.get(u);
          return {
            externalId: ctx.kit.user(u).externalId,
            attendancePct: x.pct,
            quizPct: q ? q.pct : null,
            counted: x.counted,
          };
        })
        .sort((a, b) => a.externalId.localeCompare(b.externalId));
      const checksum = crypto.createHash('sha256').update(JSON.stringify(items)).digest('hex');
      return { items, checksum };
    };
    const diff = co => {
      const cur = build(co);
      const prev = ctx.db.t('kv').get(K(co))?.v;
      const pm = new Map((prev?.items || []).map(x => [x.externalId, x]));
      const changed = cur.items.filter(x => {
        const p = pm.get(x.externalId);
        return (
          !p || p.attendancePct !== x.attendancePct || p.quizPct !== x.quizPct || p.counted !== x.counted
        );
      });
      return { cur, prev, changed };
    };
    ctx.route('GET', '/api/v1/b5/integration/passback/preview', { need: 'admin' }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      const d = diff(b.cohortId);
      return {
        cohortId: b.cohortId,
        total: d.cur.items.length,
        changed: d.changed.length,
        unchanged: d.cur.items.length - d.changed.length,
        checksum: d.cur.checksum,
        previousCommittedAt: d.prev?.at || null,
        delta: d.changed.slice(0, 200),
      };
    });
    ctx.route('POST', '/api/v1/b5/integration/passback/commit', { need: 'admin' }, r => {
      const b = ctx.validate(r.query.cohortId ? r.query : r.body, { cohortId: 'str:1..40' });
      const d = diff(b.cohortId);
      const v = { items: d.cur.items, checksum: d.cur.checksum, at: Date.now() };
      const kvT = ctx.db.t('kv');
      kvT.get(K(b.cohortId)) ? kvT.update(K(b.cohortId), { v }) : kvT.insert({ id: K(b.cohortId), v });
      ctx.log.audit(r, 'b5.passback.commit', {
        cohortId: b.cohortId,
        changed: d.changed.length,
        checksum: v.checksum,
      });
      return { committed: true, changed: d.changed.length, checksum: v.checksum };
    });
  },
});
