// B10-004: compares the server clock with a network time server (SNTP) because the ledger and every attendance time depend on it (LC-294).
import { multi, sget, act, b10t } from '../../../lib/b10.js';
import { sntp as q } from '../../../lib/b10-net.js';
export const judge = (offsetMs, warn = 500, high = 2000) => {
  const a = Math.abs(offsetMs);
  return a >= high ? 'high' : a >= warn ? 'warn' : 'ok';
};
export default multi({
  id: 'ntp-clock-monitor',
  code: 'B10-004',
  group: 'secure10',
  order: 4004,
  who: ['admin', 'auditor'],
  st: 'B',
  closes: {
    'LC-294': [
      'B',
      'The server clock is compared with a network time server every 15 minutes; drift above 500 ms warns and above 2 s alerts, and the readings are kept as evidence for the ledger timestamps',
    ],
  },
  name: 'Clock-drift monitor: server time against a network time server (SNTP)',
  summary:
    'Asks a time server (default LC_NTP_HOST, port 123) for the time using the SNTP protocol, computes the offset and round-trip delay, stores each reading and judges it: under 500 ms is fine, 500 ms to 2 s warns, 2 s or more raises an alert because ledger timestamps and attendance times would be unreliable. An admin can also run a reading against another host. Runs automatically every 15 minutes when LC_NTP_HOST is set.',
  actions: [
    sget(
      'Readings',
      '/api/v1/b10/sec/ntp',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'at', label: 'When' },
          { key: 'host', label: 'Server' },
          { key: 'offsetMs', label: 'Offset ms' },
          { key: 'delayMs', label: 'Delay ms' },
          { key: 'verdict', label: 'Verdict' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['admin', 'auditor'] },
    ),
    act(
      'run',
      'Check now',
      'POST',
      '/api/v1/b10/sec/ntp/check',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        fields: [{ name: 'host', label: 'Time server (blank = configured)', type: 'text', optional: true }],
      },
    ),
  ],
  routes(ctx) {
    const T = () => b10t(ctx)('ntp');
    const dflt = () => process.env.LC_NTP_HOST || '';
    const port = () => +process.env.LC_NTP_PORT || 123;
    const reading = async host => {
      try {
        const x = await q(host, port());
        const v = judge(x.offsetMs);
        const row = T().insert({ host, ts: Date.now(), ...x, verdict: v });
        if (v === 'high')
          ctx.kit.alert({
            kind: 'time.drift',
            key: 'ntp-drift',
            severity: 'high',
            text: `Server clock is ${x.offsetMs} ms away from ${host}`,
            ttlMs: 3600000,
          });
        return row;
      } catch (e) {
        return T().insert({ host, ts: Date.now(), error: e.message, verdict: 'unreachable' });
      }
    };
    if (dflt())
      ctx.kit.every(
        'ntp-clock-monitor',
        15 * 60000,
        async () => {
          const r = await reading(dflt());
          return { verdict: r.verdict };
        },
        { title: 'Clock drift check' },
      );
    ctx.route('GET', '/api/v1/b10/sec/ntp', { need: 'any', roles: ['admin', 'auditor'] }, () => {
      const rows = T()
        .all()
        .sort((a, b) => b.ts - a.ts)
        .slice(0, 100);
      const ok = rows.filter(x => x.verdict !== 'unreachable');
      return {
        rows: rows.map(x => ({
          at: new Date(x.ts).toISOString(),
          host: x.host,
          offsetMs: x.offsetMs ?? null,
          delayMs: x.delayMs ?? null,
          verdict: x.verdict + (x.error ? ' (' + x.error + ')' : ''),
        })),
        summary:
          dflt() || rows.length
            ? `Worst offset in the last ${ok.length} readings: ${ok.length ? Math.max(...ok.map(x => Math.abs(x.offsetMs))) : 0} ms.`
            : 'No time server configured: set LC_NTP_HOST or run a check against a host.',
      };
    });
    ctx.route('POST', '/api/v1/b10/sec/ntp/check', { need: 'admin' }, async r => {
      const b = ctx.validate(r.body, { host: 'str:3..253?' });
      const host = b.host || dflt();
      if (!host) throw new ctx.HttpError(400, 'no_time_server');
      if (!/^[a-z0-9.-]+$/i.test(host)) throw new ctx.HttpError(400, 'bad_host');
      const row = await reading(host);
      ctx.log.audit(r, 'b10.ntp_checked', { host, verdict: row.verdict });
      return {
        result: {
          host,
          offsetMs: row.offsetMs ?? null,
          delayMs: row.delayMs ?? null,
          stratum: row.stratum ?? null,
          verdict: row.verdict,
          error: row.error || null,
        },
      };
    });
  },
});
