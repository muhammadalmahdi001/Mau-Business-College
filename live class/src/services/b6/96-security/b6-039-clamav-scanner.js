// B6-039: sends every upload to a ClamAV daemon (clamd INSTREAM over TCP) and refuses files it flags; if the daemon is not configured the check is skipped and says so.
import net from 'node:net';
import { svc, get, kv } from '../../../lib/b6.js';
export const clamScan = (buf, host, port, timeoutMs = 15000) =>
  new Promise((ok, no) => {
    const s = net.connect(port, host);
    let out = '';
    const to = setTimeout(() => {
      s.destroy();
      no(new Error('clamd_timeout'));
    }, timeoutMs);
    s.on('error', e => {
      clearTimeout(to);
      no(e);
    });
    s.on('data', d => {
      out += d;
    });
    s.on('end', () => {
      clearTimeout(to);
      ok(out.replace(/\0/g, '').trim());
    });
    s.write('zINSTREAM\0');
    for (let i = 0; i < buf.length; i += 65536) {
      const c = buf.subarray(i, i + 65536);
      const l = Buffer.alloc(4);
      l.writeUInt32BE(c.length);
      s.write(l);
      s.write(c);
    }
    s.write(Buffer.alloc(4));
  });
export default svc({
  id: 'clamav-scanner',
  code: 'B6-039',
  group: 'security6',
  order: 658,
  who: ['admin'],
  st: 'K',
  name: 'Antivirus scan of uploads through ClamAV (clamd)',
  closes: {
    'LC-326': ['P', 'Real antivirus engine supported through clamd; needs a running daemon to test'],
  },
  limit:
    'TEST WITH A CLAMD DAEMON: set LC_CLAMD_HOST (and LC_CLAMD_PORT, default 3310); upload the EICAR test file and confirm HTTP 422 “malware_detected”; stop the daemon and confirm uploads are refused when LC_CLAMD_REQUIRED=1.',
  summary:
    'When LC_CLAMD_HOST is set, each upload is streamed to clamd. A “FOUND” answer refuses the upload (422) and is audited. With LC_CLAMD_REQUIRED=1 an unreachable daemon also refuses uploads; otherwise they pass and the status says the scan was skipped.',
  actions: [get('Scanner status', '/api/v1/b6/security/clamav', kv(), { auto: true })],
  init(ctx) {
    const host = () => process.env.LC_CLAMD_HOST,
      port = () => +process.env.LC_CLAMD_PORT || 3310;
    const st = { scanned: 0, found: 0, skipped: 0, errors: 0, last: null };
    ctx.hooks.around.push(async (r, rt, next) => {
      if (r.method === 'POST' && /\/materials(\/:mid\/versions)?$/.test(rt.p) && Buffer.isBuffer(r.raw)) {
        if (!host()) st.skipped++;
        else {
          try {
            const a = await clamScan(r.raw, host(), port());
            st.scanned++;
            st.last = a;
            if (/FOUND$/.test(a)) {
              st.found++;
              ctx.log.audit(r, 'b6.upload.malware', { verdict: a });
              throw new ctx.HttpError(422, 'malware_detected', { verdict: a });
            }
          } catch (e) {
            if (e.status) throw e;
            st.errors++;
            if (process.env.LC_CLAMD_REQUIRED === '1') throw new ctx.HttpError(503, 'antivirus_unavailable');
          }
        }
      }
      return next();
    });
    ctx.route('GET', '/api/v1/b6/security/clamav', { need: 'admin' }, () => ({
      configured: !!host(),
      host: host() || null,
      port: port(),
      required: process.env.LC_CLAMD_REQUIRED === '1',
      ...st,
    }));
  },
});
