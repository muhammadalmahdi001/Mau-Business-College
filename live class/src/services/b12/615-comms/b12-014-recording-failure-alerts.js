// B12-014 (LC-274): authorised staff are told as soon as a recording fails, is interrupted or is left unfinished after the class ends. First the class staff (lead, co-trainers, assessors) and administrators get a critical alert; if nobody acknowledges within 5 minutes the administrators are alerted again as an escalation. Acknowledgements are audited.
import { multi, sget, act } from '../../../lib/b12.js';
const ESCALATE_MS = 5 * 60000,
  UNFINISHED_MS = 5 * 60000;
export default multi({
  id: 'recording-failure-alerts',
  code: 'B12-014',
  group: 'comms12',
  order: 6014,
  scope: 'session',
  who: ['staff', 'admin'],
  st: 'B',
  closes: {
    'LC-274': [
      'B',
      'Authorised staff are alerted to recording failures (failed, interrupted, never finalized), with an escalation to administrators when nobody acknowledges within 5 minutes',
    ],
  },
  name: 'Recording failure alerts with escalation',
  summary:
    'When a recording fails, stops sending chunks, or is still “recording” five minutes after the class ended, the lead trainer, co-trainers, assessors and administrators receive a critical alert at once. If nobody presses “Acknowledge” within five minutes, administrators get an escalation. The page lists the alerts of this class and who acknowledged them.',
  actions: [
    sget(
      'Recording alerts of this class',
      '/api/v1/sessions/:sid/b12/recording-alerts',
      {
        type: 'table',
        path: 'alerts',
        columns: ['recordingId', 'reason', 'firstAt', 'ackAt', 'escalatedAt'],
      },
      { who: ['staff'], auto: true },
    ),
    act(
      'ack',
      'Acknowledge',
      'POST',
      '/api/v1/sessions/:sid/b12/recording-alerts/:rid/ack',
      { type: 'kv' },
      { who: ['staff'] },
    ),
    sget(
      'All open recording alerts',
      '/api/v1/b12/recording-alerts',
      {
        type: 'table',
        path: 'alerts',
        columns: ['sessionId', 'recordingId', 'reason', 'firstAt', 'escalatedAt'],
      },
      { who: ['admin'], auto: true },
    ),
  ],
  routes(ctx) {
    const A = () => ctx.db.t('b12_rec_alerts');
    const R = () => ctx.db.t('recordings');
    const reasonOf = rec =>
      rec.state === 'failed'
        ? 'failed: ' + (rec.failure || 'unknown')
        : rec.state === 'interrupted'
          ? 'interrupted: ' + (rec.failure || 'no chunks')
          : null;
    const scan = (now = Date.now()) => {
      let raised = 0,
        escalated = 0;
      for (const rec of R().all()) {
        let reason = reasonOf(rec);
        if (!reason && rec.state === 'recording') {
          const s = ctx.db.t('sessions').get(rec.sessionId);
          if (s?.state === 'ended' && now - (s.endedAt || now) > UNFINISHED_MS)
            reason = 'not finalized after the class ended';
        }
        if (!reason) continue;
        let a = A().find(x => x.recordingId === rec.id);
        if (!a) {
          a = A().insert({
            recordingId: rec.id,
            sessionId: rec.sessionId,
            reason,
            firstAt: now,
            ackAt: null,
            ackBy: null,
            escalatedAt: null,
          });
          ctx.kit.alert({
            kind: 'recording.failure',
            severity: 'critical',
            sessionId: rec.sessionId,
            key: 'b12-recfail:' + rec.id,
            ttlMs: 7 * 86400000,
            text: `Recording problem: ${reason}. Open the class recording page.`,
            alsoAdmins: true,
            data: { recordingId: rec.id },
          });
          ctx.audit.append({
            type: 'recording.failure_alerted',
            sessionId: rec.sessionId,
            targetId: rec.id,
            payload: { reason },
          });
          raised++;
        } else if (!a.ackAt && !a.escalatedAt && now - a.firstAt >= ESCALATE_MS) {
          A().update(a.id, { escalatedAt: now });
          ctx.kit.alert({
            kind: 'recording.failure.escalated',
            severity: 'critical',
            sessionId: rec.sessionId,
            audience: 'admins',
            key: 'b12-recfail-esc:' + rec.id,
            ttlMs: 7 * 86400000,
            text: `Nobody acknowledged the recording problem (${a.reason}) for ${Math.round((now - a.firstAt) / 60000)} minutes.`,
            data: { recordingId: rec.id },
          });
          ctx.audit.append({
            type: 'recording.failure_escalated',
            sessionId: rec.sessionId,
            targetId: rec.id,
            payload: { reason: a.reason },
          });
          escalated++;
        }
      }
      return { raised, escalated };
    };
    ctx.b12 = Object.assign(ctx.b12 || {}, { recAlerts: { scan } });
    ctx.bus.on('recording.state', ({ state }) => {
      if (state === 'failed' || state === 'interrupted') setImmediate(() => scan());
    });
    ctx.kit.every('b12-recording-failure-scan', 15000, () => scan(), { name: 'Recording failure alerts' });
    const row = a => ({
      recordingId: a.recordingId,
      sessionId: a.sessionId,
      reason: a.reason,
      firstAt: a.firstAt,
      ackAt: a.ackAt,
      ackBy: a.ackBy,
      escalatedAt: a.escalatedAt,
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b12/recording-alerts', { need: 'staff' }, r => ({
      alerts: A()
        .where(a => a.sessionId === r.session.id)
        .map(row),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/b12/recording-alerts/:rid/ack', { need: 'staff' }, r => {
      const a = A().find(x => x.recordingId === r.params.rid && x.sessionId === r.session.id);
      if (!a) throw new ctx.HttpError(404, 'alert_not_found');
      if (!a.ackAt) {
        A().update(a.id, { ackAt: Date.now(), ackBy: r.user.id });
        ctx.log.audit(r, 'recording.failure_acknowledged', { reason: a.reason }, a.recordingId);
      }
      return { alert: row(A().get(a.id)) };
    });
    ctx.route('GET', '/api/v1/b12/recording-alerts', { need: 'admin' }, () => ({
      alerts: A()
        .where(a => !a.ackAt)
        .map(row),
    }));
  },
});
