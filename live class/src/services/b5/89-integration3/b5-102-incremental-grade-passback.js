// B5-102: builds the grade/attendance payload for a cohort, compares it with the last payload that was committed and returns only the students whose numbers changed, with a checksum.
import crypto from 'node:crypto';
import { svc, act, kv, F, lib, r1 } from '../../../lib/b5.js';
import { sendPortalWriteback } from '../../../lib/portal-writeback.js';
export default svc({
  id: 'incremental-grade-passback',
  code: 'B5-102',
  group: 'integration3',
  order: 480,
  st: 'P',
  who: ['admin'],
  name: 'Incremental grade passback: only students whose numbers changed',
  limit:
    'Sends changed quiz and attendance summaries to the portal as advisory results; it does not change official grades.',
  summary:
    'Preview computes per-student attendance % and mean quiz % (external id, no names) and compares with the last accepted snapshot. Send delivers the changed rows and advances the snapshot only after portal confirmation. Running preview twice with no new data returns zero changes.',
  actions: [
    act('preview', 'Preview changes', 'GET', '/api/v1/b5/integration/passback/preview', kv(), {
      fields: [F.cohort({})],
    }),
    act('commit', 'Send changed results', 'POST', '/api/v1/b5/integration/passback/commit', kv(), {
      fields: [F.cohort({})],
      confirm: 'Send the changed quiz and attendance summaries to the college portal?',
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
    ctx.route('POST', '/api/v1/b5/integration/passback/commit', { need: 'admin' }, async r => {
      const b = ctx.validate(r.query.cohortId ? r.query : r.body, { cohortId: 'str:1..40' });
      const d = diff(b.cohortId);
      let delivered = false;
      if (d.changed.length) {
        const checksum = crypto.createHash('sha256').update(JSON.stringify(d.changed)).digest('hex');
        const cohortHash = crypto.createHash('sha256').update(b.cohortId).digest('hex').slice(0, 16);
        const eventId = `grades_${cohortHash}_${d.cur.checksum}`;
        const payload = {
          eventId,
          type: 'grades',
          cohortId: b.cohortId,
          checksum,
          sourceChecksum: d.cur.checksum,
          items: d.changed,
        };
        let ack;
        try {
          ack = await sendPortalWriteback({
            base: process.env.LC_PORTAL_URL || '',
            key: process.env.LC_PORTAL_KEY || '',
            path: '/results',
            eventId,
            payload,
          });
        } catch (e) {
          const reason = String(e.message || 'portal_delivery_failed').slice(0, 120);
          ctx.audit.append({
            type: 'b5.passback.delivery_failed',
            actorId: r.user.id,
            actorRole: r.user.role,
            payload: { cohortId: b.cohortId, reason },
          });
          throw new ctx.HttpError(
            reason.includes('not_configured') ? 503 : 502,
            'portal_delivery_failed',
            { message: reason },
          );
        }
        if (ack?.ok !== true)
          throw new ctx.HttpError(502, 'portal_invalid_ack', {
            message: 'The portal did not confirm the results. The local snapshot was not advanced.',
          });
        delivered = true;
      }
      const v = { items: d.cur.items, checksum: d.cur.checksum, at: Date.now() };
      const kvT = ctx.db.t('kv');
      kvT.get(K(b.cohortId)) ? kvT.update(K(b.cohortId), { v }) : kvT.insert({ id: K(b.cohortId), v });
      ctx.log.audit(r, 'b5.passback.commit', {
        cohortId: b.cohortId,
        changed: d.changed.length,
        checksum: v.checksum,
      });
      return { committed: true, delivered, changed: d.changed.length, checksum: v.checksum };
    });
  },
});
