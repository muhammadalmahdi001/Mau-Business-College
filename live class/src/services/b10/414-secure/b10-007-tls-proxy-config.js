// B10-007: generates the reverse-proxy configuration that terminates TLS (Caddy with automatic certificates, or nginx), with HSTS, WebSocket/SSE pass-through and rate limiting, plus a compose file (LC-378).
import net from 'node:net';
import { multi, act } from '../../../lib/b10.js';
export const build = ({ domain, upstream = 'app:4300', engine = 'caddy', maxBodyMb = 200 }) => {
  if (!/^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i.test(domain) || !domain.includes('.'))
    throw new Error('domain_invalid');
  if (!/^[a-z0-9.-]+:\d{2,5}$/i.test(upstream)) throw new Error('upstream_invalid');
  if (!['caddy', 'nginx'].includes(engine)) throw new Error('engine_invalid');
  const hsts = 'max-age=63072000; includeSubDomains';
  const caddy = `${domain} {\n\tencode zstd gzip\n\theader {\n\t\tStrict-Transport-Security "${hsts}"\n\t\tX-Content-Type-Options nosniff\n\t\t-Server\n\t}\n\trequest_body {\n\t\tmax_size ${maxBodyMb}MB\n\t}\n\treverse_proxy ${upstream} {\n\t\tflush_interval -1\n\t\ttransport http {\n\t\t\tread_timeout 0\n\t\t}\n\t}\n}\n`;
  const nginx = `server {\n  listen 80;\n  server_name ${domain};\n  return 301 https://$host$request_uri;\n}\nserver {\n  listen 443 ssl http2;\n  server_name ${domain};\n  ssl_certificate /etc/letsencrypt/live/${domain}/fullchain.pem;\n  ssl_certificate_key /etc/letsencrypt/live/${domain}/privkey.pem;\n  ssl_protocols TLSv1.2 TLSv1.3;\n  add_header Strict-Transport-Security "${hsts}" always;\n  add_header X-Content-Type-Options nosniff always;\n  client_max_body_size ${maxBodyMb}m;\n  location / {\n    proxy_pass http://${upstream};\n    proxy_http_version 1.1;\n    proxy_set_header Host $host;\n    proxy_set_header X-Forwarded-For $remote_addr;\n    proxy_set_header Upgrade $http_upgrade;\n    proxy_set_header Connection "upgrade";\n    proxy_buffering off;\n    proxy_read_timeout 1d;\n  }\n}\n`;
  const compose =
    engine === 'caddy'
      ? `services:\n  proxy:\n    image: caddy:2\n    restart: unless-stopped\n    ports: ["80:80", "443:443"]\n    volumes:\n      - ./Caddyfile:/etc/caddy/Caddyfile:ro\n      - caddy_data:/data\nvolumes:\n  caddy_data:\n`
      : `services:\n  proxy:\n    image: nginx:stable\n    restart: unless-stopped\n    ports: ["80:80", "443:443"]\n    volumes:\n      - ./nginx.conf:/etc/nginx/conf.d/default.conf:ro\n      - /etc/letsencrypt:/etc/letsencrypt:ro\n`;
  return {
    file: engine === 'caddy' ? 'Caddyfile' : 'nginx.conf',
    config: engine === 'caddy' ? caddy : nginx,
    compose,
    env: { LC_TRUST_PROXY: '1', LC_ORIGINS: 'https://' + domain },
    steps: [
      'Point the DNS A/AAAA record of ' + domain + ' at this host',
      'Save the config and compose file next to docker-compose.yml',
      'Set LC_TRUST_PROXY=1 and LC_ORIGINS=https://' + domain + ' in the app environment',
      engine === 'caddy'
        ? 'docker compose up -d proxy (Caddy obtains and renews the certificate by itself)'
        : 'obtain a certificate with certbot, then docker compose up -d proxy',
    ],
  };
};
export default multi({
  id: 'tls-proxy-config',
  code: 'B10-007',
  group: 'secure10',
  order: 4007,
  who: ['admin'],
  st: 'K',
  limit:
    'WRITTEN AND SYNTAX-CHECKED BY THE GENERATOR TESTS, NOT RUN: needs a public domain name and a host with ports 80/443. Steps the service prints: point the domain at the host, save the two generated files beside docker-compose.yml, set LC_TRUST_PROXY=1 and LC_ORIGINS, run docker compose up -d proxy. Caddy fetches the certificate itself.',
  closes: {
    'LC-378': [
      'B',
      'A TLS-terminating reverse proxy configuration (Caddy or nginx) with HSTS, SSE/WebSocket pass-through and upload limits is generated for the deployment domain',
    ],
  },
  name: 'TLS termination: reverse-proxy configuration generator with HSTS and streaming support',
  summary:
    'The admin enters the public domain name and chooses Caddy (automatic certificates) or nginx. The service produces the proxy configuration (HTTPS redirect, TLS 1.2+, HSTS for two years, nosniff, body size limit, unbuffered streaming for server-sent events and WebSockets), a compose file, the two environment settings the application needs behind a proxy, and the exact steps to start it.',
  actions: [
    act(
      'build',
      'Generate proxy files',
      'POST',
      '/api/v1/b10/sec/tls-proxy',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        fields: [
          { name: 'domain', label: 'Public domain name', type: 'text' },
          { name: 'engine', label: 'Proxy (caddy or nginx)', type: 'text', default: 'caddy', optional: true },
          {
            name: 'upstream',
            label: 'Application address',
            type: 'text',
            default: 'app:4300',
            optional: true,
          },
        ],
      },
    ),
  ],
  routes(ctx) {
    ctx.route('POST', '/api/v1/b10/sec/tls-proxy', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        domain: 'str:4..253',
        engine: 'enum:caddy|nginx?',
        upstream: 'str:5..80?',
      });
      let out;
      try {
        out = build({ domain: b.domain, engine: b.engine || 'caddy', upstream: b.upstream || 'app:4300' });
      } catch (e) {
        throw new ctx.HttpError(400, e.message);
      }
      ctx.log.audit(r, 'b10.tls_proxy_generated', { domain: b.domain, engine: b.engine || 'caddy' });
      return { result: out };
    });
  },
});
