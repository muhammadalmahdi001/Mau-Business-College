// B6-040: when a certificate and key are provided, the app also listens on HTTPS itself (no proxy needed) and refuses weak protocol versions.
import fs from 'node:fs';
import https from 'node:https';
import { X509Certificate } from 'node:crypto';
import { svc, get, kv } from '../../../lib/b6.js';
export default svc({
  id: 'own-tls-listener',
  code: 'B6-040',
  group: 'security6',
  order: 659,
  who: ['admin'],
  st: 'K',
  name: 'Built-in HTTPS listener with TLS 1.2+ only',
  closes: { 'LC-378': ['P', 'App can terminate TLS itself when LC_TLS_CERT and LC_TLS_KEY are set'] },
  limit:
    'TEST WITH A CERTIFICATE: set LC_TLS_CERT, LC_TLS_KEY (and LC_TLS_PORT), start the app and confirm https://host:port/api/v1/health answers and that a TLS 1.1 client is refused.',
  summary:
    'Sets up a second listener using the same request handler. Only TLS 1.2 and 1.3 are allowed. The status shows the port and certificate expiry.',
  actions: [get('TLS status', '/api/v1/b6/security/tls', kv(), { auto: true })],
  init(ctx) {
    const st = { enabled: false, port: null, notAfter: null, error: null };
    if (process.env.LC_TLS_CERT && process.env.LC_TLS_KEY) {
      try {
        const cert = fs.readFileSync(process.env.LC_TLS_CERT),
          key = fs.readFileSync(process.env.LC_TLS_KEY);
        const srv = https.createServer(
          { cert, key, minVersion: 'TLSv1.2' },
          ctx.server.listeners('request')[0],
        );
        srv.listen(+process.env.LC_TLS_PORT || 4443, () => {
          st.enabled = true;
          st.port = srv.address().port;
        });
        const prevStop = ctx.stop;
        ctx.stop = async () => {
          await new Promise(ok => srv.close(ok));
          return prevStop();
        };
        ctx.tlsServer = srv;
        try {
          st.notAfter = new X509Certificate(cert).validTo;
        } catch {}
      } catch (e) {
        st.error = String(e.message);
      }
    }
    ctx.route('GET', '/api/v1/b6/security/tls', { need: 'admin' }, r => ({
      ...st,
      requestWasSecure: r.headers['x-forwarded-proto'] === 'https' || !!r.req.socket.encrypted,
    }));
  },
});
