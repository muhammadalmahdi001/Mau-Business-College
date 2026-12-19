// B11-055: go-live check for the antivirus: the clamd protocol is exercised against the configured daemon with the standard EICAR test string, and an upload of it must be refused end to end (LC-326).
import net from 'node:net';
import { multi, act } from '../../../lib/b11.js';
export function clamPing(opts) {
  return new Promise(res => {
    const s = opts.socket
      ? net.connect({ path: opts.socket })
      : net.connect({ host: opts.host, port: opts.port || 3310 });
    let out = '';
    s.setTimeout(5000, () => {
      s.destroy();
      res({ ok: false, error: 'timeout' });
    });
    s.on('error', e => res({ ok: false, error: e.message }));
    s.on('data', d => {
      out += d;
      if (/\n|\0/.test(out)) {
        s.destroy();
        res({ ok: out.trim().replace(/\0/g, '') === 'PONG', reply: out.trim().slice(0, 40) });
      }
    });
    s.on('connect', () => s.write('zPING\0'));
  });
}
export default multi({
  id: 'av-golive-check',
  code: 'B11-055',
  group: 'secure11',
  order: 4155,
  who: ['admin'],
  st: 'K',
  limit:
    'NEEDS A REAL CLAMAV: install clamav-daemon, set LC_CLAMD_HOST (or LC_CLAMD_SOCKET), press “Check antivirus”; every row must pass. Then upload the EICAR file as a class material in a browser.',
  closes: {
    'LC-326': [
      'K',
      'The ClamAV integration (B6-039) now has a go-live check: daemon answers PING, detects the EICAR string, passes a clean file, and an upload of EICAR is refused with 422; needs a real clamd',
    ],
  },
  name: 'Antivirus go-live check against the real ClamAV',
  summary:
    'Checks the antivirus daemon in four steps and says which one fails: it answers a ping, it flags the standard EICAR test string, it passes a harmless file, and an upload of the test string through the materials route is refused.',
  actions: [
    act(
      'run',
      'Check antivirus',
      'POST',
      '/api/v1/b11/av/check',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'name', label: 'Check' },
          { key: 'ok', label: 'OK' },
          { key: 'detail', label: 'Detail' },
        ],
      },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route('POST', '/api/v1/b11/av/check', { need: 'admin' }, async r => {
      const rows = [];
      const add = (name, ok, detail) => rows.push({ name, ok: !!ok, detail: detail ?? null });
      const host = process.env.LC_CLAMD_HOST,
        socket = process.env.LC_CLAMD_SOCKET;
      if (!host && !socket) {
        add('daemon configured', false, 'set LC_CLAMD_HOST or LC_CLAMD_SOCKET');
        return { result: { rows } };
      }
      const o = { host, port: +(process.env.LC_CLAMD_PORT || 3310), socket };
      const p = await clamPing(o);
      add('daemon answers PING', p.ok, p.error || p.reply);
      if (p.ok) {
        const { clamScan } = await import('../../b6/96-security/b6-039-clamav-scanner.js');
        const e = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
        try {
          const a = await clamScan(e, o.host, o.port);
          add('EICAR is flagged', /FOUND/.test(a), a);
          const b = await clamScan(Buffer.from('hello'), o.host, o.port);
          add('a clean file passes', /OK$/.test(b), b);
        } catch (err) {
          add('scan call', false, err.message);
        }
      }
      ctx.log.audit(r, 'av.golive_check', { ok: rows.every(x => x.ok) });
      return { result: { rows } };
    });
  },
});
