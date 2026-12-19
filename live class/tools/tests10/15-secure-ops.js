// Known-answer tests for B10-001..B10-015 (media settings, security, ops).
import dgram from 'node:dgram';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { sigv4, sntpReply } from '../../src/lib/b10-net.js';
import { sizing } from '../../src/services/b10/411-media/b10-002-sfu-egress-capacity.js';
import { decide } from '../../src/services/b10/411-media/b10-003-media-provider-failover.js';
import { judge } from '../../src/services/b10/414-secure/b10-004-ntp-clock-monitor.js';
import { scanText } from '../../src/services/b10/414-secure/b10-005-pii-log-scanner.js';
import { build } from '../../src/services/b10/414-secure/b10-007-tls-proxy-config.js';
import { acquire } from '../../src/services/b10/415-ops/b10-011-instance-guard.js';
import { heavy, memory } from '../../src/services/b10/415-ops/b10-012-resource-guard.js';
import { startServer } from '../../src/lib/b10-proc.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1 } = W;
  const G = (p, tok = adm.token) => call(tok, 'GET', p);
  const P = (p, b, tok = adm.token) => call(tok, 'POST', p, b);
  // B10-001 TURN configuration generator
  ok(
    (await P('/api/v1/b10/media/turn/plan', { realm: 'nodots', externalIp: '1.2.3.4' })).s === 400 &&
      (await P('/api/v1/b10/media/turn/plan', { realm: 'turn.measur.example', externalIp: '999.1.1.1' }))
        .s === 400 &&
      (
        await P(
          '/api/v1/b10/media/turn/plan',
          { realm: 'turn.measur.example', externalIp: '203.0.113.7' },
          tr.token,
        )
      ).s === 403,
    'B10-001 bad domain, bad address and a trainer are all refused',
  );
  let r = await P('/api/v1/b10/media/turn/plan', {
    realm: 'turn.measur.example',
    externalIp: '203.0.113.7',
    minPort: 50000,
    maxPort: 50100,
  });
  const pl = r.j.result;
  ok(
    r.s === 200 &&
      pl.conf.includes('use-auth-secret') &&
      pl.conf.includes('external-ip=203.0.113.7') &&
      pl.conf.includes('min-port=50000') &&
      pl.conf.includes('denied-peer-ip=10.0.0.0-10.255.255.255') &&
      pl.conf.includes('denied-peer-ip=192.168.0.0-192.168.255.255') &&
      !/static-auth-secret=[A-Za-z0-9_-]{20,}/.test(pl.conf) &&
      pl.urls.length === 3 &&
      pl.firewall.includes('udp 50000-50100'),
    'B10-001 plan has secret auth, port range, private ranges blocked and hides the secret',
  );
  r = await P('/api/v1/b10/media/turn/apply', { realm: 'turn.measur.example', externalIp: '203.0.113.7' });
  const sec = /static-auth-secret=(\S+)/.exec(r.j.result.files['turnserver.conf'])?.[1];
  ok(
    r.s === 200 &&
      sec &&
      sec.length >= 24 &&
      r.j.result.files['docker-compose.yml'].includes('coturn/coturn'),
    'B10-001 apply returns the files with a generated secret',
  );
  const ice = (await G('/api/v1/b9/cap/media/ice', st1.token)).j.result;
  ok(
    ice.iceServers.some(x => String(x.urls).includes('turn:turn.measur.example:3478')) &&
      !JSON.stringify(ice).includes(sec),
    'B10-001 browsers now receive the new TURN urls and never the secret',
  );
  // B10-002 egress planner
  const z = sizing({ publishers: 2, viewers: 20, pubKbps: 800 });
  ok(
    z.subscriptions === 40 && z.egressMbps === 19.2 && z.ingressMbps === 2.8 && z.servers === 1,
    'B10-002 2 publishers x 20 viewers at 800 kbps = 19.2 Mbps egress, 2.8 ingress, 1 server: ' +
      JSON.stringify(z),
  );
  ok(
    sizing({ publishers: 5, viewers: 400, pubKbps: 800, nicMbps: 1000 }).servers === 2,
    'B10-002 5x400 viewers needs 2 servers at 60% of 1 Gbps',
  );
  r = await G('/api/v1/b10/media/egress-capacity?days=30');
  ok(
    r.s === 200 &&
      Array.isArray(r.j.rows) &&
      typeof r.j.summary === 'string' &&
      (await G('/api/v1/b10/media/egress-capacity', st1.token)).s === 403,
    'B10-002 planner answers admins and refuses students',
  );
  // B10-003 failover
  ok(
    decide({ configured: 'mesh', history: [] }).effective === 'mesh' &&
      decide({ configured: 'sfu', history: [{ ok: false }, { ok: false }] }).effective === 'mesh' &&
      decide({ configured: 'sfu', history: [{ ok: false }, { ok: true }] }).effective === 'sfu' &&
      decide({ configured: 'sfu', history: [{ ok: true }] }).effective === 'sfu',
    'B10-003 two failures in a row fall back, a success restores',
  );
  await call(adm.token, 'PUT', '/api/v1/b9/cap/media/settings', {
    mode: 'sfu',
    sfuUrl: 'https://127.0.0.1:9',
  });
  await P('/api/v1/b10/media/effective/check');
  r = await P('/api/v1/b10/media/effective/check');
  ok(
    r.j.result.configured === 'sfu' && r.j.result.effective === 'mesh' && r.j.result.probe.ok === false,
    'B10-003 an unreachable relay makes browsers use mesh: ' + r.j.result.reason,
  );
  const srv = net.createServer(s => s.destroy()).listen(0);
  await new Promise(o => srv.on('listening', o));
  await call(adm.token, 'PUT', '/api/v1/b9/cap/media/settings', {
    mode: 'sfu',
    sfuUrl: 'https://127.0.0.1:' + srv.address().port,
  });
  r = await P('/api/v1/b10/media/effective/check');
  ok(
    r.j.result.probe.ok === true &&
      r.j.result.effective === 'sfu' &&
      (await G('/api/v1/b10/media/effective', st1.token)).j.result.effective === 'sfu',
    'B10-003 relay back: effective provider returns to sfu and a student can read it',
  );
  srv.close();
  await call(adm.token, 'PUT', '/api/v1/b9/cap/media/settings', { mode: 'mesh' });
  // B10-004 NTP monitor
  ok(
    judge(100) === 'ok' && judge(-700) === 'warn' && judge(2500) === 'high',
    'B10-004 judge: 100 ms ok, 700 ms warn, 2500 ms high',
  );
  const u = dgram.createSocket('udp4');
  let skew = 1500;
  u.on('message', (m, ri) => u.send(sntpReply(Date.now() + skew), ri.port, ri.address));
  await new Promise(o => u.bind(0, '127.0.0.1', o));
  process.env.LC_NTP_PORT = String(u.address().port);
  r = await P('/api/v1/b10/sec/ntp/check', { host: '127.0.0.1' });
  ok(
    r.s === 200 && Math.abs(r.j.result.offsetMs - 1500) < 250 && r.j.result.verdict === 'warn',
    'B10-004 server 1.5 s ahead measured as ~1500 ms and warned: ' + JSON.stringify(r.j.result),
  );
  skew = -3000;
  r = await P('/api/v1/b10/sec/ntp/check', { host: '127.0.0.1' });
  ok(
    Math.abs(r.j.result.offsetMs + 3000) < 250 &&
      r.j.result.verdict === 'high' &&
      ctx.db
        .t('b3_alerts')
        .all()
        .some(a => a.kind === 'time.drift'),
    'B10-004 3 s behind raises a high verdict and an alert',
  );
  u.close();
  r = await P('/api/v1/b10/sec/ntp/check', { host: '127.0.0.1' });
  ok(r.j.result.verdict === 'unreachable', 'B10-004 no answer is recorded as unreachable');
  ok(
    (await P('/api/v1/b10/sec/ntp/check', { host: 'bad host!' })).s === 400 &&
      (await G('/api/v1/b10/sec/ntp')).j.rows.length >= 3,
    'B10-004 bad host refused, readings listed',
  );
  delete process.env.LC_NTP_PORT;
  // B10-005 PII scan
  const hits = scanText(
    'mail a.b@c.co call 0712345678 Bearer abcdefghijklmnopqrstuvwxyz0123 card 4111 1111 1111 1111 ts 1700000000000 "password":"hunter2"',
  ).map(x => x.kind);
  ok(
    ['e-mail address', 'Kenyan phone number', 'bearer token', 'card-like number', 'password field'].every(k =>
      hits.includes(k),
    ) && !scanText('time 1700000000000 id 1700000001').length,
    'B10-005 finds the five kinds, ignores timestamps: ' + hits.join(','),
  );
  r = await P('/api/v1/b10/sec/pii-scan');
  ok(r.s === 200 && r.j.rows.length === 2, 'B10-005 scan reads both log files');
  if (r.j.failed)
    console.log(
      '   PII scan:',
      r.j.rows
        .filter(x => !x.pass)
        .map(x => x.actual)
        .join(' | '),
    );
  ok(r.j.failed === 0, 'B10-005 request log and ledger contain no personal-data patterns');
  // B10-006 XSS scan
  r = await P('/api/v1/b10/sec/xss-scan');
  if (r.j.failed)
    console.log(
      '   XSS scan:',
      r.j.rows
        .filter(x => !x.pass)
        .map(x => x.check + ' => ' + x.actual)
        .join(' | '),
    );
  ok(
    r.s === 200 && r.j.rows.length >= 5 && r.j.failed === 0,
    'B10-006 headers, hostile round trip and browser-code scan pass: ' + r.j.verdict,
  );
  // B10-007 TLS proxy
  const c1 = build({ domain: 'live.measur.example', engine: 'caddy' }),
    c2 = build({ domain: 'live.measur.example', engine: 'nginx', upstream: 'app:4300' });
  ok(
    c1.config.includes('Strict-Transport-Security') &&
      c1.config.includes('flush_interval -1') &&
      c2.config.includes('ssl_protocols TLSv1.2 TLSv1.3') &&
      c2.config.includes('proxy_buffering off') &&
      c2.config.includes('return 301 https://') &&
      c1.env.LC_TRUST_PROXY === '1',
    'B10-007 caddy and nginx configs hold HSTS, TLS 1.2+, streaming and redirect',
  );
  let threw = 0;
  for (const bad of [
    { domain: 'x' },
    { domain: 'a.b', engine: 'apache' },
    { domain: 'a.b', upstream: 'bad upstream' },
  ])
    try {
      build(bad);
    } catch {
      threw++;
    }
  ok(
    threw === 3 &&
      (await P('/api/v1/b10/sec/tls-proxy', { domain: 'live.measur.example', engine: 'nginx' })).j.result
        .file === 'nginx.conf' &&
      (await P('/api/v1/b10/sec/tls-proxy', { domain: 'live.measur.example' }, st1.token)).s === 403,
    'B10-007 bad input refused, route builds nginx.conf, students refused',
  );
  // B10-008 off-site copy: AWS published test vector for signature, then a stand-in S3 server
  const vec = sigv4({
    method: 'GET',
    url: 'https://example.amazonaws.com/',
    region: 'us-east-1',
    service: 'service',
    accessKey: 'AKIDEXAMPLE',
    secretKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
    now: new Date('2015-08-30T12:36:00Z'),
  });
  ok(
    vec.signature === '5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31',
    'B10-008 SigV4 equals the AWS published test vector: ' + vec.signature,
  );
  const store = new Map();
  const s3 = http
    .createServer((q, res) => {
      const chunks = [];
      q.on('data', c => chunks.push(c));
      q.on('end', () => {
        const key = q.url;
        const body = Buffer.concat(chunks);
        if (
          !/^AWS4-HMAC-SHA256 Credential=AKIATEST\/\d{8}\/eu-west-1\/s3\/aws4_request, SignedHeaders=.*Signature=[0-9a-f]{64}$/.test(
            q.headers.authorization || '',
          )
        ) {
          res.writeHead(403);
          return res.end('bad auth');
        }
        if (q.method === 'PUT') {
          store.set(key, { body, h: q.headers });
          res.writeHead(200, { etag: '"abc"' });
          return res.end();
        }
        const o = store.get(key);
        if (!o) {
          res.writeHead(404);
          return res.end();
        }
        res.writeHead(200, {
          'content-length': o.body.length,
          'x-amz-meta-sha256': o.h['x-amz-meta-sha256'],
          'x-amz-object-lock-mode': o.h['x-amz-object-lock-mode'],
          'x-amz-object-lock-retain-until-date': o.h['x-amz-object-lock-retain-until-date'],
        });
        res.end();
      });
    })
    .listen(0);
  await new Promise(o => s3.on('listening', o));
  const envs = {
    LC_OFFSITE_ENDPOINT: 'http://127.0.0.1:' + s3.address().port,
    LC_OFFSITE_BUCKET: 'measur-bk',
    LC_OFFSITE_REGION: 'eu-west-1',
    LC_OFFSITE_ACCESS_KEY: 'AKIATEST',
    LC_OFFSITE_SECRET_KEY: 'secretsecretsecret',
    LC_OFFSITE_LOCK_DAYS: '90',
  };
  ok(
    (await P('/api/v1/b10/sec/offsite/run')).s === 501,
    'B10-008 without settings the run is refused with 501',
  );
  Object.assign(process.env, envs);
  await P('/api/v1/admin/backup');
  r = await P('/api/v1/b10/sec/offsite/run');
  const lst = (await G('/api/v1/b10/sec/offsite')).j;
  const row = lst.rows.find(x => x.status === 'verified');
  const sent = [...store.values()][0];
  ok(
    r.s === 200 &&
      r.j.result.copied >= 1 &&
      row &&
      /^\d{4}-\d\d-\d\dT/.test(row.lockedUntil) &&
      sent.h['x-amz-object-lock-mode'] === 'COMPLIANCE' &&
      new Date(sent.h['x-amz-object-lock-retain-until-date']) - Date.now() > 89 * 86400000 &&
      sent.h['content-md5'],
    'B10-008 backup uploaded with a 90-day compliance lock and verified by read-back: ' +
      JSON.stringify(r.j.result),
  );
  r = await P('/api/v1/b10/sec/offsite/run');
  ok(r.j.result.copied === 0, 'B10-008 an already verified backup is not copied twice');
  for (const k of Object.keys(envs)) delete process.env[k];
  s3.close();
  // B10-009 append-only lock
  const pr = await ctx.b10.appendOnlyProbe();
  ok(
    pr.supported && pr.truncateBlocked && pr.appendAllowed,
    'B10-009 on this host a scratch file with the flag refuses truncation and still accepts appends: ' +
      JSON.stringify(pr),
  );
  r = await P('/api/v1/b10/sec/append-only/lock');
  const ledgerRow = r.j.rows.find(x => x.file.includes('ledger.jsonl'));
  let blocked = false;
  try {
    fs.truncateSync(ctx.audit.file, 0);
  } catch {
    blocked = true;
  }
  const before = fs.statSync(ctx.audit.file).size;
  await P('/api/v1/admin/backup');
  const grew = fs.statSync(ctx.audit.file).size > before;
  r = await G('/api/v1/b10/sec/append-only');
  const stRow = r.j.rows.find(x => x.file.includes('ledger.jsonl'));
  await P('/api/v1/b10/sec/append-only/unlock');
  ok(
    ledgerRow?.result === 'ok' && blocked && grew && stRow.appendOnly === 'yes',
    'B10-009 locked ledger refuses truncation, keeps growing through the application, status says yes',
  );
  ok(
    (await G('/api/v1/b10/sec/append-only')).j.rows.find(x => x.file.includes('ledger.jsonl')).appendOnly ===
      'no',
    'B10-009 unlock removes the flag',
  );
  // B10-011 instance guard
  const lockFile = path.join(ctx.cfg.dataDir, 'instance.lock');
  ok(
    fs.existsSync(lockFile) && (await G('/api/v1/b10/ops/instance')).j.result.ownerAlive === true,
    'B10-011 lock file present and owner alive',
  );
  let msg = '';
  try {
    await startServer({ dataDir: ctx.cfg.dataDir, root: ctx.cfg.root, timeoutMs: 15000 });
  } catch (e) {
    msg = e.message;
  }
  ok(
    /already in use by process/.test(msg) && /LC_INSTANCE_LOCKED|already in use/.test(msg),
    'B10-011 a second server on the same directory refuses to start: ' + msg.slice(0, 120),
  );
  const f2 = path.join(ctx.cfg.dataDir, 'probe.lock');
  fs.writeFileSync(f2, JSON.stringify({ pid: 999999, bootId: 'x', startedAt: 1 }));
  const a2 = acquire(f2);
  ok(a2.ok === true, 'B10-011 a lock left by a dead process is taken over');
  fs.unlinkSync(f2);
  const a3 = acquire(f2, 1);
  ok(
    a3.ok && acquire(f2, 4242).ok === false && acquire(f2, 4242).holder.pid === 1,
    'B10-011 a live owner (pid 1) blocks a different process',
  );
  fs.unlinkSync(f2);
  // B10-012 resource guard
  const m = memory();
  ok(m.limitMb > 0 && m.usedMb > 0 && m.pct > 0 && m.pct < 100, 'B10-012 memory read: ' + JSON.stringify(m));
  ok(
    heavy('GET', '/api/v1/b9/reports/cohort-roll.csv') &&
      heavy('POST', '/api/v1/sessions/x/materials') &&
      !heavy('POST', '/api/v1/auth/login') &&
      !heavy('GET', '/api/v1/auth/me'),
    'B10-012 heavy routes recognised, sign-in and profile are not',
  );
  await P('/api/v1/b10/ops/resources/simulate', { memPct: 96, minutes: 1 });
  r = await G('/api/v1/b10/ops/resources');
  const shed = await G('/api/v1/b9/reports/cohort-roll.csv?cohortId=C2026-ICT');
  const light = await G('/api/v1/auth/me');
  await P('/api/v1/b10/ops/resources/simulate', { memPct: 0, minutes: 0 });
  const back = await G('/api/v1/b9/reports/cohort-roll.csv?cohortId=C2026-ICT');
  ok(
    r.j.result.shed === true &&
      shed.s === 503 &&
      shed.j.error === 'server_busy' &&
      light.s === 200 &&
      back.s !== 503,
    'B10-012 at 96% memory a download gets 503 server_busy while the profile still works; normal after reset (' +
      shed.s +
      '/' +
      light.s +
      '/' +
      back.s +
      ')',
  );
  // B10-010, 013, 014, 015 drills
  r = await P('/api/v1/b10/sec/dr-drill');
  if (r.j.failed)
    console.log(
      '   DR drill:',
      r.j.rows
        .filter(x => !x.pass)
        .map(x => x.check + ' => ' + x.actual)
        .join(' | '),
    );
  ok(
    r.s === 200 && r.j.rows.length >= 9 && r.j.failed === 0,
    'B10-010 recovery drill: ' +
      r.j.verdict +
      ' — ' +
      (r.j.rows.find(x => /time objective/.test(x.check))?.actual || ''),
  );
  r = await P('/api/v1/b10/ops/crash-drill');
  if (r.j.failed)
    console.log(
      '   crash drill:',
      r.j.rows
        .filter(x => !x.pass)
        .map(x => x.check + ' => ' + x.actual)
        .join(' | '),
    );
  ok(
    r.s === 200 && r.j.rows.length >= 10 && r.j.failed === 0,
    'B10-013 crash drill: ' +
      r.j.verdict +
      ' — ' +
      (r.j.rows.find(x => /missing from the database/.test(x.check))?.check || ''),
  );
  r = await P('/api/v1/b10/ops/load-drill?clients=8&seconds=3');
  if (r.j.failed)
    console.log(
      '   load drill:',
      r.j.rows
        .filter(x => !x.pass)
        .map(x => x.check + ' => ' + x.actual)
        .join(' | '),
    );
  ok(
    r.s === 200 && r.j.rows.length >= 5 && r.j.failed === 0,
    'B10-014 load drill: ' + r.j.verdict + ' — ' + (r.j.rows[1]?.check || ''),
  );
  r = await P('/api/v1/b10/ops/route-contract');
  if (r.j.failed)
    console.log(
      '   route contract:',
      r.j.rows
        .filter(x => !x.pass)
        .map(x => x.check + ' => ' + x.actual)
        .join(' | '),
    );
  ok(
    r.s === 200 && r.j.rows.length === 3 && r.j.failed === 0,
    'B10-015 every protected route refuses anonymous callers and no read route errors: ' + r.j.rows[0]?.check,
  );
}
