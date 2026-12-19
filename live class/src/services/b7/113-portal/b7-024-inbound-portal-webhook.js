// B7-024: the portal can push signed events (roster changed, person deactivated); each is verified, de-duplicated and applied.
import crypto from 'node:crypto';
import { svc, get, tbl, b7t, hmacHex, safeEq } from '../../../lib/b7.js';
export default svc({
  id: 'inbound-portal-webhook',
  code: 'B7-024',
  closes: {
    'LC-530': ['P', 'Inbound portal event contract with signature, timestamp window and replay protection'],
  },
  group: 'portal7',
  order: 831,
  who: ['admin'],
  name: 'Inbound portal webhook: HMAC-signed events verified, replay-proof and applied',
  summary:
    'POST /api/v1/integration/b7/portal-events with headers x-portal-timestamp (±5 min) and x-portal-signature = hex HMAC-SHA256 of “timestamp.body” using LC_PORTAL_WEBHOOK_SECRET. Each event id is applied once. Types: roster.changed (runs the roster sync now), user.deactivated (account deactivated, seats removed), timetable.changed (recorded for the next sync).',
  actions: [
    get(
      'Received events',
      '/api/v1/b7/portal/inbound',
      tbl('rows', 'at|Received|time', 'type|Type', 'eventId|Id', 'outcome|Outcome'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = b7t(ctx)('inbound');
    const secret = () => process.env.LC_PORTAL_WEBHOOK_SECRET || '';
    ctx.route('POST', '/api/v1/integration/b7/portal-events', { public: true, raw: true }, r => {
      const s = secret();
      if (!s) throw new ctx.HttpError(503, 'webhook_secret_not_configured');
      const ts = +r.headers['x-portal-timestamp'];
      if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 300000)
        throw new ctx.HttpError(401, 'timestamp_out_of_window');
      const body = (r.raw || Buffer.alloc(0)).toString('utf8');
      const want = hmacHex(s, ts + '.' + body);
      if (!safeEq(String(r.headers['x-portal-signature'] || ''), want)) {
        ctx.bus.emit('auth.failed', { ip: r.ip, path: r.path });
        throw new ctx.HttpError(401, 'bad_signature');
      }
      let ev;
      try {
        ev = JSON.parse(body);
      } catch {
        throw new ctx.HttpError(400, 'invalid json');
      }
      const b = ctx.validate(ev, {
        id: 'str:3..80',
        type: 'enum:roster.changed|user.deactivated|timetable.changed',
        data: 'obj?',
      });
      if (T.find(x => x.eventId === b.id)) return { duplicate: true };
      let outcome = 'recorded';
      if (b.type === 'user.deactivated') {
        const u = ctx.db.t('users').find(x => x.externalId === String(b.data?.externalId));
        if (u && u.active) {
          ctx.db.t('users').update(u.id, { active: false });
          for (const m of ctx.db
            .t('memberships')
            .where(
              m => m.userId === u.id && ['active', 'disconnected', 'suspended', 'waiting'].includes(m.state),
            ))
            ctx.seats.setState(m, 'removed', { actor: 'portal', reason: 'identity_deactivated' });
          ctx.rt.kickUser?.(u.id);
          outcome = 'deactivated ' + u.externalId;
        } else outcome = 'no_such_active_user';
      } else if (b.type === 'roster.changed') {
        const res = ctx.b7?.rosterSync?.(b.data?.cohortId);
        outcome = res
          ? `roster synced (${res.added || 0} added, ${res.removed || 0} removed)`
          : 'sync not available';
      }
      T.insert({ at: Date.now(), type: b.type, eventId: b.id, outcome });
      ctx.audit.append({
        type: 'b7.portal.inbound',
        actorId: 'portal',
        actorRole: 'service',
        payload: { type: b.type, id: b.id, outcome },
      });
      return { ok: true, outcome };
    });
    ctx.route('GET', '/api/v1/b7/portal/inbound', { need: 'admin' }, () => ({
      configured: !!secret(),
      rows: T.all()
        .sort((a, b) => b.at - a.at)
        .slice(0, 100),
    }));
  },
});
