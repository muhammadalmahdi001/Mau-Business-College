// B6-007: asks an NTP server (SNTP over UDP) for the time and compares it with the server clock; alerts when the offset is too large.
import dgram from 'node:dgram';
import { autoSvc } from '../../../lib/b6.js';
const DEF = { host: process.env.LC_NTP_HOST || 'pool.ntp.org', maxOffsetMs: 2000, timeoutMs: 3000 };
const query = (host, timeoutMs) =>
  new Promise((ok, no) => {
    const s = dgram.createSocket('udp4');
    const pkt = Buffer.alloc(48);
    pkt[0] = 0x1b;
    const t0 = Date.now();
    const to = setTimeout(() => {
      s.close();
      no(new Error('ntp_timeout'));
    }, timeoutMs);
    s.on('message', m => {
      clearTimeout(to);
      const t3 = Date.now();
      s.close();
      const sec = m.readUInt32BE(40) - 2208988800,
        frac = m.readUInt32BE(44) / 2 ** 32;
      const srv = (sec + frac) * 1000;
      ok({ offsetMs: Math.round(srv - (t0 + t3) / 2), rttMs: t3 - t0 });
    });
    s.on('error', e => {
      clearTimeout(to);
      no(e);
    });
    s.send(pkt, 123, host, e => e && no(e));
  });
export default autoSvc({
  id: 'time-sync-monitor',
  code: 'B6-007',
  group: 'ledger6',
  order: 606,
  st: 'K',
  name: 'Time-sync monitor: server clock against an NTP server',
  closes: { 'LC-294': ['P', 'NTP offset monitored and alerted; strategy documented in the status'] },
  limit:
    'TEST ON A HOST WITH OUTBOUND UDP 123: the code is complete but this build could not reach an NTP server. Check that one run returns an offset and that an offset above the limit raises an alert.',
  summary:
    'Hourly SNTP query; the offset and round-trip are kept (last 100). Strategy: the server clock is the only source of ledger timestamps; the host must run chrony or systemd-timesyncd, and this monitor alerts when the offset passes the limit.',
  def: DEF,
  labels: { host: 'NTP host', maxOffsetMs: 'Alert above offset (ms)', timeoutMs: 'Timeout (ms)' },
  ranges: { maxOffsetMs: '50..600000', timeoutMs: '500..20000' },
  everyMs: 3600000,
  rows: 'rows',
  cols: [
    { key: 'ts', label: 'When', fmt: 'time' },
    { key: 'offsetMs', label: 'Offset (ms)' },
    { key: 'rttMs', label: 'Round trip (ms)' },
    { key: 'error', label: 'Error' },
  ],
  async run(ctx, c) {
    const T = ctx.db.t('b6_timesync');
    let r;
    try {
      r = await query(c.host, c.timeoutMs);
      T.insert({ ts: Date.now(), ...r });
    } catch (e) {
      T.insert({ ts: Date.now(), error: String(e.message) });
      return { error: String(e.message) };
    }
    const all = T.all();
    for (const x of all.slice(0, Math.max(0, all.length - 100))) T.remove(x.id);
    if (Math.abs(r.offsetMs) > c.maxOffsetMs)
      ctx.kit.alert({
        kind: 'clock.offset',
        severity: 'critical',
        text: `Server clock is ${r.offsetMs} ms from ${c.host}. Ledger timestamps depend on it.`,
        audience: 'admins',
        key: 'b6:clock',
        ttlMs: 6 * 3600000,
      });
    return r;
  },
  extra: ctx => ({ rows: ctx.db.t('b6_timesync').all().slice(-30).reverse() }),
});
