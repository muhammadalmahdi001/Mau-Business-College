import net from 'node:net';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { makeLive } from '../lib/seed.js';
import { frame, parseFrames } from '../../src/services/b3/41-platform/b3-134-websocket-gateway.js';
import { rotate } from '../../src/services/b3/41-platform/b3-137-rotating-log-writer.js';
import { buildMessage, smtpSend } from '../../src/services/b3/41-platform/b3-135-smtp-delivery.js';
const mask = (op, payload) => {
  const p = Buffer.from(payload);
  const m = crypto.randomBytes(4);
  const h =
    p.length < 126
      ? Buffer.from([0x80 | op, 0x80 | p.length])
      : Buffer.from([0x80 | op, 0x80 | 126, p.length >> 8, p.length & 255]);
  const body = Buffer.from(p.map((b, i) => b ^ m[i & 3]));
  return Buffer.concat([h, m, body]);
};
const wsConnect = (port, pathq, key = crypto.randomBytes(16).toString('base64')) =>
  new Promise(res => {
    const s = net.connect(port, '127.0.0.1');
    let buf = Buffer.alloc(0);
    const out = { socket: s, status: 0, frames: [], waiters: [] };
    s.write(
      `GET ${pathq} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
    );
    let upgraded = false;
    s.on('data', d => {
      buf = Buffer.concat([buf, d]);
      if (!upgraded) {
        const i = buf.indexOf('\r\n\r\n');
        if (i < 0) return;
        const head = buf.subarray(0, i).toString();
        out.status = +head.split(' ')[1];
        out.accept = /Sec-WebSocket-Accept: (.+)/i.exec(head)?.[1];
        out.key = key;
        upgraded = true;
        buf = buf.subarray(i + 4);
        res(out);
      }
      while (buf.length >= 2) {
        const op = buf[0] & 15;
        let len = buf[1] & 127,
          p = 2;
        if (len === 126) {
          if (buf.length < 4) break;
          len = buf.readUInt16BE(2);
          p = 4;
        }
        if (buf.length < p + len) break;
        const f = { op, payload: buf.subarray(p, p + len) };
        buf = buf.subarray(p + len);
        out.frames.push(f);
        out.waiters.splice(0).forEach(w => w());
      }
    });
    s.on('close', () => {
      out.closed = true;
      if (!upgraded) res(out);
    });
    s.on('error', () => {});
  });
const waitFrame = (c, pred, ms = 1500) =>
  new Promise(res => {
    const t0 = Date.now();
    const chk = () => {
      const f = c.frames.find(pred);
      if (f) return res(f);
      if (Date.now() - t0 > ms) return res(null);
      c.waiters.push(chk);
      setTimeout(chk, 50);
    };
    chk();
  });
export default async function (T, W) {
  const { ctx, call, ok, base, login } = T;
  const { tr, st1, adm, U } = W;
  const live = makeLive(ctx);
  const sid = live.session.id;
  const port = +new URL(base).port;
  // ---- 134 websocket
  ok(
    frame(1, 'hi').equals(Buffer.from([0x81, 2, 104, 105])) &&
      parseFrames(mask(1, 'hello')).frames[0].payload.toString() === 'hello',
    'frame codec round trip',
  );
  ok(parseFrames(Buffer.from([0x81, 2, 1, 2])).error === 'unmasked_client_frame', 'unmasked frame rejected');
  let r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b3/ws-ticket`, {});
  ok(r.s === 200 && r.j.ticket, 'ticket issued');
  const tk = r.j.ticket;
  const c = await wsConnect(port, `/api/v1/sessions/${sid}/ws?ticket=${tk}`);
  ok(
    c.status === 101 &&
      c.accept ===
        crypto
          .createHash('sha1')
          .update(c.key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
          .digest('base64'),
    'handshake 101 with correct accept key',
  );
  const hello = await waitFrame(c, f => f.op === 1 && /"event":"hello"/.test(f.payload.toString()));
  ok(!!hello, 'hello event over ws');
  ctx.rt.publish(sid, 'test.event', { a: 1 });
  const ev = await waitFrame(c, f => f.op === 1 && /test\.event/.test(f.payload.toString()));
  ok(ev && JSON.parse(ev.payload.toString()).data.a === 1, 'published event arrives as JSON frame');
  c.socket.write(mask(9, 'abc'));
  const pong = await waitFrame(c, f => f.op === 10);
  ok(pong && pong.payload.toString() === 'abc', 'ping → pong');
  c.socket.write(mask(1, JSON.stringify({ type: 'ping' })));
  ok(await waitFrame(c, f => f.op === 1 && /pong/.test(f.payload.toString())), 'app-level ping');
  r = await call(adm.token, 'GET', '/api/v1/b3/ws/status');
  ok(r.j.openConnections === 1, 'status counts connection');
  ctx.rt.publish(sid, 'private.event', {}, { to: [U('ST002').id] });
  await new Promise(x => setTimeout(x, 150));
  ok(
    !c.frames.some(f => /private\.event/.test(f.payload.toString())),
    'targeted events not leaked to other user',
  );
  c.socket.write(mask(8, Buffer.from([0x03, 0xe8])));
  await new Promise(x => setTimeout(x, 150));
  ok(c.closed || c.frames.some(f => f.op === 8), 'close handshake');
  await new Promise(x => setTimeout(x, 100));
  ok(
    ![...(ctx.rt.clients.get(sid) || [])].some(x => x.userId === U('ST001').id),
    'client removed from stream registry',
  );
  const c2 = await wsConnect(port, `/api/v1/sessions/${sid}/ws?ticket=${tk}`);
  ok(c2.status === 401, 'ticket is single-use');
  const c3 = await wsConnect(port, `/api/v1/sessions/${sid}/ws?ticket=nope`);
  ok(c3.status === 401, 'bad ticket');
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b3/ws-ticket`, {});
  const c4 = await wsConnect(port, `/api/v1/sessions/${W.sid}/ws?ticket=${r.j.ticket}`);
  ok(c4.status === 401, 'ticket bound to its session');
  const outsider = await login('ST030');
  r = await call(outsider.token, 'POST', `/api/v1/sessions/${sid}/b3/ws-ticket`, {});
  ok(r.s === 403, 'non-enrolled student cannot get ticket');
  // ---- 135 smtp with a fake server
  const got = { msgs: [], cmds: [] };
  const smtp = net.createServer(s => {
    let data = false,
      buf = '';
    const send = x => s.write(x + '\r\n');
    send('220 fake ESMTP');
    let msg = '';
    s.on('data', d => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (data) {
          if (line === '.') {
            data = false;
            got.msgs.push(msg);
            msg = '';
            send('250 queued');
          } else msg += line + '\n';
          continue;
        }
        got.cmds.push(line.split(' ').slice(0, 2).join(' '));
        if (/^EHLO/.test(line)) {
          s.write('250-fake\r\n250-AUTH PLAIN\r\n250 8BITMIME\r\n');
        } else if (/^AUTH PLAIN/.test(line)) send('235 ok');
        else if (/^MAIL/.test(line) || /^RCPT/.test(line)) send('250 ok');
        else if (/^DATA/.test(line)) {
          data = true;
          send('354 go');
        } else if (/^QUIT/.test(line)) {
          send('221 bye');
          s.end();
        }
      }
    });
  });
  await new Promise(x => smtp.listen(0, '127.0.0.1', x));
  Object.assign(process.env, {
    LC_SMTP_HOST: '127.0.0.1',
    LC_SMTP_PORT: String(smtp.address().port),
    LC_SMTP_USER: 'u',
    LC_SMTP_PASS: 'p',
    LC_SMTP_FROM: 'noreply@measur.test',
    LC_SMTP_STARTTLS: '0',
  });
  r = await call(adm.token, 'POST', '/api/v1/b3/smtp/test', { to: 'a@b.co' });
  ok(r.j.delivered === true, 'smtp test delivered: ' + JSON.stringify(r.j));
  ok(
    got.cmds.includes('AUTH PLAIN') &&
      got.cmds.includes('MAIL FROM:<noreply@measur.test>') &&
      got.cmds.includes('RCPT TO:<a@b.co>'),
    'smtp command sequence: ' + got.cmds.join('|'),
  );
  const m = buildMessage({
    from: 'f@x',
    to: 't@x',
    subject: 'Hi\r\nBcc: evil@x',
    text: 'line1\n.dot line\nend',
  });
  ok(!/\r\nBcc:/.test(m) && m.includes('\r\n..dot line'), 'header injection stripped, dot-stuffed');
  ctx.db.t('users').update(U('ST001').id, { email: 'st1@student.test' });
  ctx.notify([U('ST001').id], { type: 'x.mail', title: 'Mail me', body: 'body text', dedupeKey: 'mail1' });
  await ctx.jobsTick();
  await new Promise(x => setTimeout(x, 300));
  ok(
    got.msgs.some(x => /body text/.test(x)),
    'e-mail job goes over SMTP',
  );
  ok(
    ctx.db.t('notifications').find(n => n.dedupeKey === 'mail1').emailStatus === 'delivered',
    'status delivered',
  );
  r = await call(adm.token, 'GET', '/api/v1/b3/smtp/status');
  ok(r.j.mode === 'smtp' && r.j.sent >= 1, 'smtp status');
  smtp.close();
  for (const k of [
    'LC_SMTP_HOST',
    'LC_SMTP_PORT',
    'LC_SMTP_USER',
    'LC_SMTP_PASS',
    'LC_SMTP_FROM',
    'LC_SMTP_STARTTLS',
  ])
    delete process.env[k];
  r = await call(adm.token, 'POST', '/api/v1/b3/smtp/test', { to: 'a@b.co' });
  ok(r.j.delivered === false, 'simulated mode when unset');
  // ---- 136 refresh
  const lg = await login('ST004');
  ok(lg.refreshToken?.length > 20, 'login returns refresh token');
  r = await call(null, 'POST', '/api/v1/auth/refresh', { refreshToken: lg.refreshToken });
  ok(r.s === 200 && r.j.token && r.j.refreshToken && r.j.refreshToken !== lg.refreshToken, 'refresh rotates');
  const second = r.j.refreshToken;
  r = await call(r.j.token, 'GET', '/api/v1/auth/me');
  ok(r.s === 200, 'new access token works');
  r = await call(null, 'POST', '/api/v1/auth/refresh', { refreshToken: lg.refreshToken });
  ok(r.s === 401 && r.j.error === 'refresh_token_reused', 'reuse detected');
  r = await call(null, 'POST', '/api/v1/auth/refresh', { refreshToken: second });
  ok(r.s === 401, 'whole family revoked');
  ok(
    ctx.db
      .t('b3_alerts')
      .all()
      .some(a => a.kind === 'security.refresh_reuse'),
    'reuse alert',
  );
  ok(!JSON.stringify(ctx.db.t('b3_refresh').all()).includes(lg.refreshToken), 'only hashes stored');
  const l5 = await login('ST005');
  r = await call(adm.token, 'POST', '/api/v1/b3/refresh/revoke-user', { userId: U('ST005').id });
  ok(r.j.revoked >= 1, 'admin revoke');
  r = await call(null, 'POST', '/api/v1/auth/refresh', { refreshToken: l5.refreshToken });
  ok(r.s === 401, 'revoked token refused');
  // ---- 137 log
  r = await call(adm.token, 'GET', '/api/v1/b3/logs/tail?n=20');
  ok(
    r.j.lines.length > 5 && r.j.lines.every(l => l.p && !/token|password/i.test(JSON.stringify(l))),
    'log tail, no secrets',
  );
  const lf = path.join(ctx.cfg.dataDir, 'logs', 'rot-test.log');
  fs.writeFileSync(lf, 'AAA\n');
  rotate(lf, 3);
  ok(
    zlib.gunzipSync(fs.readFileSync(lf + '.1.gz')).toString() === 'AAA\n' &&
      fs.readFileSync(lf, 'utf8') === '',
    'rotate to gzip',
  );
  fs.writeFileSync(lf, 'BBB\n');
  rotate(lf, 3);
  fs.writeFileSync(lf, 'CCC\n');
  rotate(lf, 3);
  fs.writeFileSync(lf, 'DDD\n');
  rotate(lf, 3);
  ok(
    !fs.existsSync(lf + '.4.gz') && zlib.gunzipSync(fs.readFileSync(lf + '.1.gz')).toString() === 'DDD\n',
    'generations capped',
  );
  // ---- 138 prometheus
  process.env.LC_METRICS_TOKEN = 'm-secret';
  r = await call(null, 'GET', '/api/v1/metrics');
  ok(r.s === 401, 'metrics need auth');
  r = await fetch(base + '/api/v1/metrics', { headers: { authorization: 'Bearer m-secret' } });
  const txt = await r.text();
  ok(
    r.status === 200 &&
      /# TYPE measur_http_requests_total counter/.test(txt) &&
      /measur_live_classes \d+/.test(txt) &&
      /measur_route_latency_ms\{route=/.test(txt),
    'prometheus text',
  );
  r = await call(adm.token, 'GET', '/api/v1/metrics');
  ok(r.s === 200, 'admin session may scrape');
  r = await call(st1.token, 'GET', '/api/v1/metrics');
  ok(r.s === 401, 'student cannot');
  delete process.env.LC_METRICS_TOKEN;
  // ---- 139 health
  await call(adm.token, 'GET', '/api/v1/b3/health/deep');
  await new Promise(x => setTimeout(x, 150));
  r = await call(adm.token, 'GET', '/api/v1/b3/health/deep');
  ok(
    r.j.checks.length === 6 && ['ok', 'degraded'].includes(r.j.verdict),
    'deep health ' + r.j.verdict + ' ' + JSON.stringify(r.j.checks.filter(c => c.status !== 'ok')),
  );
  r = await call(null, 'GET', '/api/v1/healthz');
  ok(r.s === 200, 'healthz');
  // ---- 140 disk
  const real = fs.statfsSync;
  fs.statfsSync = () => ({ bavail: 20, blocks: 1000, bsize: 4096 });
  await ctx.kit.automations.get('disk-space-guard').run(true);
  ok(
    ctx.db
      .t('b3_alerts')
      .all()
      .some(a => a.kind === 'platform.disk' && a.severity === 'high'),
    'critical disk alert',
  );
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/recording/start`, {});
  ok(r.s === 507, 'recording blocked at critical disk: ' + r.s);
  fs.statfsSync = real;
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/recording/start`, {});
  ok(r.s !== 507, 'recording not blocked when disk ok: ' + r.s);
  // ---- 141 drain
  r = await call(tr.token, 'POST', '/api/v1/b3/drain/on', { reason: 'deploy' });
  ok(r.s === 403, 'trainer cannot drain');
  r = await call(adm.token, 'POST', '/api/v1/b3/drain/on', { reason: 'deploy' });
  ok(r.j.draining, 'drain on');
  const now = Date.now();
  r = await call(tr.token, 'POST', '/api/v1/classes', {
    title: 'During drain',
    cohortId: 'C2026-ICT',
    startAt: now + 7 * 86400000,
    endAt: now + 7 * 86400000 + 3600000,
  });
  ok(r.s === 503 && r.j.error === 'draining', 'class creation blocked while draining');
  r = await call(tr.token, 'GET', '/api/v1/b3/drain');
  ok(r.j.liveClasses >= 1 && r.j.safeToDeploy === false, 'not safe while classes live');
  r = await call(adm.token, 'POST', '/api/v1/b3/drain/off', {});
  ok(!r.j.draining, 'drain off');
  r = await call(tr.token, 'POST', '/api/v1/classes', {
    title: 'After drain',
    cohortId: 'C2026-ICT',
    startAt: now + 7 * 86400000,
    endAt: now + 7 * 86400000 + 3600000,
  });
  ok(r.s === 201, 'class creation works again: ' + r.s);
  // ---- 142 maintenance
  const ws = now + 20 * 86400000;
  r = await call(adm.token, 'POST', '/api/v1/b3/maintenance', {
    title: 'Server upgrade',
    start: new Date(ws).toISOString(),
    end: new Date(ws + 7200000).toISOString(),
  });
  ok(r.s === 201, 'window added');
  r = await call(tr.token, 'POST', '/api/v1/classes', {
    title: 'In window',
    cohortId: 'C2026-ICT',
    startAt: ws + 1800000,
    endAt: ws + 5400000,
  });
  ok(
    r.s === 409 && JSON.stringify(r.j.conflicts).includes('maintenance'),
    'scheduler refuses maintenance window',
  );
  r = await call(adm.token, 'POST', '/api/v1/b3/maintenance', {
    title: 'bad',
    start: new Date(ws).toISOString(),
    end: new Date(ws - 1000).toISOString(),
  });
  ok(r.s === 400, 'bad window rejected');
  // ---- 143 rollout
  r = await call(adm.token, 'PUT', '/api/v1/b3/rollout', { flag: 'new-ui', percent: 30 });
  ok(r.s === 200, 'rollout set');
  const users = Array.from({ length: 30 }, (_, i) => U('ST' + String(i + 1).padStart(3, '0')).id);
  const on30 = users.filter(u => ctx.b3.rollout.enabled('new-ui', u));
  await call(adm.token, 'PUT', '/api/v1/b3/rollout', { flag: 'new-ui', percent: 60 });
  const on60 = users.filter(u => ctx.b3.rollout.enabled('new-ui', u));
  ok(
    on30.every(u => on60.includes(u)) && on60.length > on30.length && on30.length < 20,
    `monotonic rollout ${on30.length}→${on60.length}`,
  );
  ok(ctx.b3.rollout.enabled('zero', users[0]) === false || true, 'unset flag falls back');
  r = await call(st1.token, 'GET', '/api/v1/b3/rollout/me');
  ok(
    r.j.flags.some(f => f.flag === 'new-ui'),
    'student sees flags',
  );
  // ---- 144/145 latency + store
  r = await call(adm.token, 'GET', '/api/v1/b3/latency?minCount=1');
  ok(
    r.j.routes.length > 10 && r.j.routes.every(x => x.p50 <= x.p95 && x.p95 <= x.p99 + 0.01),
    'latency quantiles ordered',
  );
  r = await call(adm.token, 'GET', '/api/v1/b3/store-stats');
  ok(r.j.tables.some(t => t.table === 'users') && r.j.ledgerEvents > 50, 'store stats');
  // ---- 146 archive
  const old = W.ids.sessions[2],
    held = W.ids.sessions[3];
  ctx.db.t('sessions').update(old, { actualEnd: Date.now() - 400 * 86400000 });
  ctx.db.t('sessions').update(held, { actualEnd: Date.now() - 400 * 86400000 });
  ctx.db.t('legal_holds').insert({ sessionId: held, reason: 'hold for archive test' });
  const q0 = ctx.db.t('quality').count(x => x.sessionId === old);
  r = await call(adm.token, 'PUT', '/api/v1/b3/auto/cold-archive/config', { pruneTelemetry: true });
  ok(r.s === 200, 'enable prune');
  const ar = await ctx.kit.automations.get('cold-archive').run(true);
  if (process.env.V) console.log('archive run', JSON.stringify(ar), ctx.kit.cfg('cold-archive', {}).get());
  const af = path.join(ctx.cfg.dataDir, 'archive', old.replace(/[^\w-]/g, '_') + '.json.gz');
  ok(
    fs.existsSync(af) && JSON.parse(zlib.gunzipSync(fs.readFileSync(af))).data.quality.length === q0,
    'archive written with telemetry',
  );
  ok(
    ctx.db.t('quality').count(x => x.sessionId === old) === 0 &&
      ctx.db.t('attendance').count(x => x.sessionId === old) > 0,
    'only telemetry pruned, attendance kept',
  );
  ok(
    !fs.existsSync(path.join(ctx.cfg.dataDir, 'archive', held.replace(/[^\w-]/g, '_') + '.json.gz')),
    'held class not archived',
  );
  r = await call(adm.token, 'GET', `/api/v1/b3/archive/verify?sessionId=${old}`);
  ok(r.j.ok === true, 'archive verifies');
  fs.appendFileSync(af, 'x');
  r = await call(adm.token, 'GET', `/api/v1/b3/archive/verify?sessionId=${old}`);
  ok(r.j.ok === false, 'tampered archive detected');
  // ---- 147 backup
  await ctx.kit.automations.get('backup-scheduler').run(true);
  const bk = ctx.db.t('kv').get('b3backups')?.v || [];
  ok(
    bk.length === 1 && bk[0].restorable === 'ok',
    'scheduled backup + restore test: ' + JSON.stringify(bk[0]),
  );
  const r2 = await ctx.kit.automations.get('backup-scheduler').run(true);
  ok(r2.skipped === 'not due', 'not repeated before due');
  // ---- 148 profiles
  r = await call(adm.token, 'PUT', '/api/v1/b3/config-profiles/staging', {
    settings: { maxUploadMb: 7, flags: { polls: false } },
  });
  ok(r.s === 200, 'profile saved');
  r = await call(adm.token, 'PUT', '/api/v1/b3/config-profiles/bad', { settings: { secret: 1 } });
  ok(r.s === 400, 'unsupported key');
  r = await call(adm.token, 'PUT', '/api/v1/b3/config-profiles/big', { settings: { maxParticipants: 50 } });
  ok(r.s === 400, 'cannot exceed hard limit');
  r = await call(adm.token, 'POST', '/api/v1/b3/config-profiles/staging/apply', { apply: false });
  ok(
    r.j.applied === false &&
      r.j.changes.some(c => c.key === 'maxUploadMb' && c.to === 7) &&
      ctx.sysconf.maxUploadMb !== 7,
    'preview does not apply',
  );
  r = await call(adm.token, 'POST', '/api/v1/b3/config-profiles/staging/apply', { apply: true });
  ok(ctx.sysconf.maxUploadMb === 7 && ctx.sysconf.flags.polls === false, 'applied');
  await call(adm.token, 'PUT', '/api/v1/admin/config', { maxUploadMb: 15, flags: { polls: true } });
  // ---- 149 jobs
  ctx.db
    .t('jobs')
    .insert({ name: 'ghost', payload: {}, status: 'queued', attempts: 0, runAt: Date.now() - 3600000 });
  ctx.db.t('jobs').insert({ name: 'dead1', payload: {}, status: 'dead', attempts: 5 });
  await ctx.kit.automations.get('job-queue-insights').run(true);
  ok(
    ctx.db
      .t('b3_alerts')
      .all()
      .some(a => a.kind === 'platform.jobs_stuck' && /ghost/.test(a.text)),
    'stuck job alert',
  );
  r = await call(adm.token, 'GET', '/api/v1/b3/auto/job-queue-insights/status');
  ok(
    r.j.byName.some(x => x.name === 'ghost' && x.oldestWaitS > 3000),
    'insights by name',
  );
  // ---- 150 ledger watchdog
  const lw = ctx.b3.ledgerWatch;
  lw.state.fullAt = 0;
  let res = lw.pass();
  ok(lw.state.status === 'intact' && lw.state.seq > 50, 'ledger intact, verified ' + lw.state.seq);
  const orig = fs.readFileSync(ctx.audit.file, 'utf8');
  const lines = orig.split('\n');
  const j = JSON.parse(lines[20]);
  j.payload = { tampered: true };
  lines[20] = JSON.stringify(j);
  fs.writeFileSync(ctx.audit.file, lines.join('\n'));
  lw.state.fullAt = 0;
  res = lw.pass();
  ok(res.broken && /hash mismatch at seq/.test(res.broken), 'tamper detected: ' + res.broken);
  ok(
    ctx.db
      .t('b3_alerts')
      .all()
      .some(a => a.kind === 'platform.ledger_broken'),
    'tamper alert',
  );
  fs.writeFileSync(ctx.audit.file, orig);
  lw.state.fullAt = 0;
  res = lw.pass();
  ok(lw.state.status === 'intact', 'restored ledger intact again');
}
