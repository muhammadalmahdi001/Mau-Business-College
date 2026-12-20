// B11-050: two-way timetable: sessions that were moved, cancelled or finished here are told back to the portal, with retries, and the portal's confirmation is re-checked on a schedule (LC-513, LC-055).
import { multi, sget, b11t } from '../../../lib/b11.js';
import crypto from 'node:crypto';
export const signBody = (key, ts, body) =>
  crypto
    .createHmac('sha256', key)
    .update(ts + '.' + body)
    .digest('hex');
export const changeOf = (type, s) => ({
  type,
  ref: s.timetableRef || null,
  sessionId: s.id,
  classId: s.classId,
  status: s.status,
  start: s.plannedStart,
  end: s.plannedEnd,
  at: Date.now(),
});
export default multi({
  id: 'timetable-writeback',
  code: 'B11-050',
  group: 'integ11',
  order: 4150,
  who: ['admin'],
  st: 'B',
  limit:
    'Verified against the stand-in portal’s /timetable-update endpoint; the real portal’s endpoint and field names may need a mapping.',
  closes: {
    'LC-513': [
      'K',
      'Timetable contract is two-way: moves, cancellations and completions are written back with a signed, retried request; verified against the stand-in portal only',
    ],
    'LC-055': [
      'K',
      'Sessions are re-checked against the portal timetable on a schedule and the “official” flag follows the portal; verified against the stand-in portal only',
    ],
  },
  name: 'Two-way timetable: write changes back and re-check confirmation',
  summary:
    'When a session is rescheduled, cancelled or ended, a signed change record is sent to the portal timetable endpoint and retried with growing delays until accepted. Every ten minutes the sessions that claim to be on the official timetable are re-checked against the portal’s latest data, and the flag and an alert follow what the portal says.',
  actions: [
    sget(
      'Write-back queue',
      '/api/v1/b11/portal/timetable-writeback',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    const base = () => process.env.LC_PORTAL_URL,
      key = () => process.env.LC_PORTAL_KEY || '';
    const deliver = async row => {
      const body = JSON.stringify(row.change);
      const ts = String(Date.now());
      try {
        const res = await fetch(base().replace(/\/$/, '') + '/timetable-update', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-portal-key': key(),
            'x-timestamp': ts,
            'x-signature': signBody(key(), ts, body),
            'x-change-id': row.id,
          },
          body,
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) throw new Error('portal_' + res.status);
        T('timetable_out').update(row.id, { state: 'delivered', deliveredAt: Date.now() });
        return true;
      } catch (e) {
        const n = (row.attempts || 0) + 1;
        T('timetable_out').update(row.id, {
          attempts: n,
          state: n >= 8 ? 'dead' : 'retry',
          nextAt: Date.now() + Math.min(3600000, 30000 * 2 ** n),
          lastError: String(e.message).slice(0, 120),
        });
        return false;
      }
    };
    const enqueue = (type, s) => {
      if (!base()) return null;
      return T('timetable_out').insert({
        change: changeOf(type, s),
        state: 'retry',
        attempts: 0,
        nextAt: Date.now(),
      });
    };
    ctx.bus.on('session.rescheduled', ({ session }) => enqueue('rescheduled', session));
    ctx.bus.on('session.state', ({ session, to }) => {
      if (['cancelled', 'ended'].includes(to)) enqueue(to, session);
    });
    const pump = async () => {
      if (!base()) return { skipped: true };
      let sent = 0;
      for (const row of T('timetable_out')
        .where(x => ['retry'].includes(x.state) && x.nextAt <= Date.now())
        .slice(0, 20))
        if (await deliver(row)) sent++;
      return { sent };
    };
    const recheck = () => {
      let flipped = 0;
      if (!base()) return { skipped: true };
      for (const s of ctx.db
        .t('sessions')
        .where(s => s.timetableRef && ['scheduled', 'open'].includes(s.status))) {
        const ok = ctx.portal.timetableConfirms(s.timetableRef);
        if (!!s.official !== ok) {
          ctx.db.t('sessions').update(s.id, { official: ok });
          flipped++;
          if (!ok)
            ctx.kit.alert({
              kind: 'timetable.unconfirmed',
              key: 'tt:' + s.id,
              severity: 'warn',
              text: 'A session is no longer confirmed by the portal timetable',
              ttlMs: 6 * 3600000,
            });
        }
      }
      return { flipped };
    };
    ctx.kit.every('b11-timetable-writeback', 60000, async () => ({ ...(await pump()) }), {
      title: 'Timetable write-back',
    });
    ctx.kit.every('b11-timetable-recheck', 600000, async () => recheck(), { title: 'Timetable re-check' });
    ctx.b11 = ctx.b11 || {};
    ctx.b11.timetablePump = pump;
    ctx.b11.timetableRecheck = recheck;
    ctx.b11.timetableEnqueue = enqueue;
    ctx.route('GET', '/api/v1/b11/portal/timetable-writeback', { need: 'admin' }, () => {
      const rows = T('timetable_out').all();
      const by = {};
      for (const x of rows) by[x.state] = (by[x.state] || 0) + 1;
      return {
        result: {
          enabled: !!base(),
          byState: by,
          last: rows.slice(-5).map(x => ({
            id: x.id,
            type: x.change.type,
            state: x.state,
            attempts: x.attempts,
            error: x.lastError || null,
          })),
        },
      };
    });
  },
});
