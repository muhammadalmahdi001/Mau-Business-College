// B5-103: batches final attendance records not yet exported into a checksummed envelope; committing the batch id marks them exported exactly once.
import crypto from 'node:crypto';
import { svc, act, kv, F } from '../../../lib/b5.js';
export default svc({
  id: 'attendance-batch-exporter',
  code: 'B5-103',
  group: 'integration3',
  order: 481,
  st: 'P',
  who: ['admin'],
  name: 'Attendance batch exporter: exactly-once batches of final attendance',
  limit:
    'Batch building, checksum and exactly-once marking are implemented and checked here; delivery to the real portal endpoint and its acceptance of this envelope format are unverified.',
  summary:
    'Build collects attendance rows whose state is final and that no committed batch contains (up to the limit, default 200) into an envelope with a deterministic batch id and SHA-256 checksum. Commit with that batch id marks the rows exported; committing the same id again changes nothing.',
  actions: [
    act('build', 'Build next batch', 'GET', '/api/v1/b5/integration/attendance-batch', kv(), {
      fields: [F.num('limit', 'Max rows', 200)],
    }),
    act('commit', 'Commit batch', 'POST', '/api/v1/b5/integration/attendance-batch/commit', kv(), {
      fields: [{ name: 'batchId', label: 'Batch id', type: 'text' }],
    }),
  ],
  init(ctx) {
    const X = () => ctx.db.t('b5_att_exported');
    const pending = lim => {
      const done = new Set(
        X()
          .all()
          .map(x => x.attendanceId),
      );
      const out = [];
      for (const a of ctx.db
        .t('attendance')
        .all()
        .sort((p, q) => p.createdAt - q.createdAt)) {
        if (a.state !== 'final' || done.has(a.id)) continue;
        const s = ctx.db.t('sessions').get(a.sessionId);
        const k = s && ctx.kit.cls(s);
        const u = ctx.db.t('users').get(a.userId);
        if (!k || !u) continue;
        out.push({
          attendanceId: a.id,
          studentId: u.externalId,
          classRef: k.timetableRef || s.id,
          cohortId: k.cohortId,
          status: ctx.kit.statusOf(a),
          attendedMin: Math.round((a.computed?.attendedMs || 0) / 60000),
        });
        if (out.length >= lim) break;
      }
      return out;
    };
    const envelope = items => {
      const ids = items.map(i => i.attendanceId).sort();
      const batchId = 'b5b_' + crypto.createHash('sha256').update(ids.join(',')).digest('hex').slice(0, 20);
      const checksum = crypto.createHash('sha256').update(JSON.stringify(items)).digest('hex');
      return { batchId, checksum, count: items.length, items };
    };
    ctx.route('GET', '/api/v1/b5/integration/attendance-batch', { need: 'admin' }, r => {
      const lim = Math.max(1, Math.min(1000, Number(r.query.limit) || 200));
      return envelope(pending(lim));
    });
    ctx.route('POST', '/api/v1/b5/integration/attendance-batch/commit', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { batchId: 'str:5..60' });
      if (X().find(x => x.batchId === b.batchId))
        return { committed: false, alreadyCommitted: true, batchId: b.batchId };
      const env = envelope(pending(1000));
      const mine = pending(1000);
      let match = null;
      for (let n = mine.length; n >= 1 && !match; n--) {
        const e = envelope(mine.slice(0, n));
        if (e.batchId === b.batchId) match = mine.slice(0, n);
        if (n < mine.length - 400) break;
      }
      ctx.kit.need(match, 409, 'batch_not_current', { hint: 'build a new batch' });
      for (const i of match) X().insert({ attendanceId: i.attendanceId, batchId: b.batchId, at: Date.now() });
      ctx.log.audit(r, 'b5.attendance_batch.commit', { batchId: b.batchId, count: match.length });
      return {
        committed: true,
        batchId: b.batchId,
        count: match.length,
        nextPending: env.count - match.length,
      };
    });
  },
});
