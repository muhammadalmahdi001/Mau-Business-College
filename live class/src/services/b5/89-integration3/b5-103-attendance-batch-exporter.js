// B5-103: batches final attendance records not yet exported into a checksummed envelope; committing the batch id marks them exported exactly once.
import crypto from 'node:crypto';
import { svc, act, kv, F } from '../../../lib/b5.js';
import { sendPortalWriteback } from '../../../lib/portal-writeback.js';
export default svc({
  id: 'attendance-batch-exporter',
  code: 'B5-103',
  group: 'integration3',
  order: 481,
  st: 'P',
  who: ['admin'],
  name: 'Attendance batch exporter: exactly-once batches of final attendance',
  limit:
    'Sends final attendance records to the portal with a signed, idempotent batch; the portal stores them separately from official attendance.',
  summary:
    'Build previews final attendance rows that have not been accepted by the portal. Send delivers the next batch and marks rows delivered only after portal confirmation. Previously committed local-only batches are retried instead of being silently skipped.',
  actions: [
    act('build', 'Build next batch', 'GET', '/api/v1/b5/integration/attendance-batch', kv(), {
      fields: [F.num('limit', 'Max rows', 200)],
    }),
    act('deliver', 'Send next attendance batch', 'POST', '/api/v1/b5/integration/attendance-batch/deliver', kv(), {
      fields: [F.num('limit', 'Max rows', 200)],
      confirm: 'Send these final attendance records to the college portal?',
    }),
  ],
  init(ctx) {
    const X = () => ctx.db.t('b5_att_exported');
    const pending = lim => {
      const done = new Set(
        X()
          .where(x => !!x.portalDeliveredAt)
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
    const deliver = async (r, items) => {
      const batch = envelope(items);
      if (!items.length) return { committed: false, delivered: false, count: 0, nextPending: 0 };
      const eventId = 'attendance_' + batch.batchId;
      let ack;
      try {
        ack = await sendPortalWriteback({
          base: process.env.LC_PORTAL_URL || '',
          key: process.env.LC_PORTAL_KEY || '',
          path: '/attendance-batch',
          eventId,
          payload: { ...batch, eventId, type: 'attendance' },
        });
      } catch (e) {
        const reason = String(e.message || 'portal_delivery_failed').slice(0, 120);
        ctx.audit.append({
          type: 'b5.attendance_batch.delivery_failed',
          actorId: r.user.id,
          actorRole: r.user.role,
          payload: { batchId: batch.batchId, reason },
        });
        throw new ctx.HttpError(
          reason.includes('not_configured') ? 503 : 502,
          'portal_delivery_failed',
          { message: reason },
        );
      }
      if (ack?.ok !== true)
        throw new ctx.HttpError(502, 'portal_invalid_ack', {
          message: 'The portal did not confirm the attendance batch. It remains queued for retry.',
        });
      for (const item of items) {
        const prior = X().find(row => row.attendanceId === item.attendanceId);
        if (prior)
          X().update(prior.id, { batchId: batch.batchId, portalDeliveredAt: Date.now() });
        else
          X().insert({
            attendanceId: item.attendanceId,
            batchId: batch.batchId,
            at: Date.now(),
            portalDeliveredAt: Date.now(),
          });
      }
      const nextPending = pending(1000).length;
      ctx.log.audit(r, 'b5.attendance_batch.deliver', { batchId: batch.batchId, count: items.length });
      return {
        committed: true,
        delivered: true,
        duplicate: ack.duplicate === true,
        batchId: batch.batchId,
        count: items.length,
        nextPending,
      };
    };
    ctx.route('POST', '/api/v1/b5/integration/attendance-batch/deliver', { need: 'admin' }, async r => {
      const b = ctx.validate(r.body || r.query, { limit: 'int:1..1000?' });
      const limit = Math.max(1, Math.min(1000, Number(b.limit) || 200));
      return deliver(r, pending(limit));
    });
    ctx.route('POST', '/api/v1/b5/integration/attendance-batch/commit', { need: 'admin' }, async r => {
      const b = ctx.validate(r.body, { batchId: 'str:5..80' });
      if (X().find(row => row.batchId === b.batchId && row.portalDeliveredAt))
        return { committed: false, alreadyCommitted: true, batchId: b.batchId };
      const mine = pending(1000);
      let match = null;
      for (let n = mine.length; n >= 1 && !match; n--) {
        const e = envelope(mine.slice(0, n));
        if (e.batchId === b.batchId) match = mine.slice(0, n);
        if (n < mine.length - 400) break;
      }
      ctx.kit.need(match, 409, 'batch_not_current', { hint: 'build a new batch' });
      return deliver(r, match);
    });
  },
});
