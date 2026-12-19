// Targeted tests for B7-089..B7-108 (recording, platform delivery, database and media-server pieces). Media files are made with ffmpeg and checked with ffprobe.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
const probe = f =>
  parseFloat(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'csv=p=0',
      f,
    ]).toString(),
  );
const rawGet = (port, p, headers = {}) =>
  new Promise((res, rej) => {
    const q = http.request({ port, host: '127.0.0.1', path: p, headers }, r => {
      const c = [];
      r.on('data', d => c.push(d));
      r.on('end', () => res({ s: r.statusCode, h: r.headers, body: Buffer.concat(c) }));
    });
    q.on('error', rej);
    q.end();
  });
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1, st2, live, lastIct } = W;
  const A = (m, p, b, x) => call(adm.token, m, p, b, x),
    R = (m, p, b, x) => call(tr.token, m, p, b, x);
  const T = n => ctx.db.t(n);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  fs.rmSync('/tmp/lc-t.webm', { force: true });
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=4',
    '-f',
    'lavfi',
    '-i',
    'testsrc=duration=4:size=160x120:rate=10',
    '-c:v',
    'libvpx',
    '-g',
    '5',
    '-c:a',
    'libopus',
    '-shortest',
    '/tmp/lc-t.webm',
  ]);
  const truth = probe('/tmp/lc-t.webm');
  const rec = T('recordings').insert({
    sessionId: lastIct,
    state: 'ready',
    startedAt: Date.now() - 4000000,
    durationMs: 4000,
    file: '/tmp/lc-t.webm',
    chunks: [],
  });
  // B7-089 EBML inspector
  const { inspectWebm } = await import('../../src/services/b7/122-record/b7-089-webm-container-inspector.js');
  const x = inspectWebm(fs.readFileSync('/tmp/lc-t.webm'));
  ok(
    x.valid && x.docType === 'webm' && Math.abs(x.durationSec - truth) < 0.05,
    `B7-089 duration ${x.durationSec} equals ffprobe ${truth}`,
  );
  ok(
    x.tracks.length === 2 &&
      x.tracks.some(t2 => t2.type === 'video' && t2.codec === 'V_VP8') &&
      x.tracks.some(t2 => t2.type === 'audio' && t2.codec === 'A_OPUS') &&
      x.clusters >= 1 &&
      x.hasCues,
    'B7-089 tracks, codecs, clusters and cues: ' + JSON.stringify(x.tracks) + ' clusters ' + x.clusters,
  );
  ok(inspectWebm(Buffer.from('not a webm file at all')).valid === false, 'B7-089 non-EBML data is invalid');
  fs.rmSync('/tmp/lc-live.webm', { force: true });
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=duration=2',
    '-c:a',
    'libopus',
    '-f',
    'webm',
    '-live',
    '1',
    '-cluster_time_limit',
    '500',
    '/tmp/lc-live.webm',
  ]);
  const lv = inspectWebm(fs.readFileSync('/tmp/lc-live.webm'));
  ok(
    lv.valid && lv.tracks.length === 1 && lv.tracks[0].type === 'audio',
    'B7-089 live-style (unknown-size segment) file parsed: ' + JSON.stringify(lv.issues),
  );
  const ins = (await R('GET', `/api/v1/sessions/${lastIct}/b7/recordings/${rec.id}/inspect`)).j.inspection;
  ok(
    ins.valid && ins.issues === 'none' && ins.tracks === 'video:V_VP8, audio:A_OPUS',
    'B7-089 route reports a clean file: ' + ins.issues,
  );
  T('recordings').update(rec.id, { durationMs: 30000 });
  ok(
    /differs from the reported/.test(
      (await R('GET', `/api/v1/sessions/${lastIct}/b7/recordings/${rec.id}/inspect`)).j.inspection.issues,
    ),
    'B7-089 mismatching reported duration flagged',
  );
  T('recordings').update(rec.id, { durationMs: 4000 });
  // B7-090 heatmap
  const sA = ctx.identity.ensure('ST001'),
    sB = ctx.identity.ensure('ST002');
  const tokB = st2.token;
  const p = (tok, ranges) =>
    call(tok, 'POST', `/api/v1/sessions/${lastIct}/recordings/${rec.id}/b7/watched`, { ranges });
  T('recordings').update(rec.id, { durationMs: 180000 });
  ok(
    (
      await p(st1.token, [
        [0, 30],
        [20, 70],
      ])
    ).s === 202 && (await p(tokB, [[30, 50]])).s === 202,
    'B7-090 ranges accepted',
  );
  ok(
    JSON.stringify(
      T('b7_replay_ranges')
        .all()
        .find(r => r.userId === sA.id).ranges,
    ) === '[[0,70]]',
    'B7-090 overlapping ranges merged',
  );
  const ht = (await R('GET', `/api/v1/sessions/${lastIct}/b7/recordings/${rec.id}/heat`)).j;
  ok(
    ht.slots.length === 3 &&
      ht.slots[0].viewers === 2 &&
      ht.slots[1].viewers === 1 &&
      ht.slots[2].viewers === 0 &&
      ht.viewersTotal === 2 &&
      ht.mostWatchedMinute === '0',
    'B7-090 per-minute viewers 2,1,0: ' + JSON.stringify(ht.slots),
  );
  ok(
    (await p(st1.token, [[10, 5]])).s === 202 &&
      JSON.stringify(
        T('b7_replay_ranges')
          .all()
          .find(r => r.userId === sA.id).ranges,
      ) === '[[0,70]]',
    'B7-090 backwards range ignored',
  );
  ok(
    (await call(st1.token, 'GET', `/api/v1/sessions/${lastIct}/b7/recordings/${rec.id}/heat`)).s === 403,
    'B7-090 students cannot read the heat strip',
  );
  // B7-091 chapters
  const t0 = Date.now() - 4000000;
  T('recordings').update(rec.id, { startedAt: t0, durationMs: 3600000 });
  T('polls').insert({
    sessionId: lastIct,
    title: 'Poll A',
    type: 'single',
    options: [],
    correct: null,
    anonymous: false,
    status: 'closed',
    openedAt: t0 + 120000,
  });
  T('polls').insert({
    sessionId: lastIct,
    title: 'Before recording',
    type: 'single',
    options: [],
    correct: null,
    anonymous: false,
    status: 'closed',
    openedAt: t0 - 60000,
  });
  T('quizzes').insert({
    sessionId: lastIct,
    title: 'Quiz Z',
    kind: 'quiz',
    questions: [],
    status: 'closed',
    openedAt: t0 + 300000,
    createdAt: t0 + 300000,
  });
  T('sm_history').insert({ sessionId: lastIct, from: 'live', to: 'paused', ts: t0 + 600000 });
  T('sm_history').insert({ sessionId: lastIct, from: 'paused', to: 'live', ts: t0 + 900000 });
  const ch = (
    await call(st1.token, 'GET', `/api/v1/sessions/${lastIct}/b7/recordings/${rec.id}/event-chapters`)
  ).j.chapters;
  ok(
    ch.length === 4 &&
      ch[0].offsetSec === 120 &&
      ch[0].at === '02:00' &&
      ch[1].title === 'Quiz Z' &&
      ch[1].offsetSec === 300 &&
      ch[2].title === 'Class paused' &&
      ch[3].offsetSec === 900 &&
      !ch.some(c => c.title === 'Before recording'),
    'B7-091 chapters ordered with exact offsets: ' + JSON.stringify(ch.map(c => c.at + ' ' + c.title)),
  );
  // B7-092 clip maker
  const mk = r => R('POST', `/api/v1/sessions/${lastIct}/b7/clips`, { rid: rec.id, ranges: r, title: 'cut' });
  const c1 = await mk(['0.5-1.5', '2-3']);
  ok(
    c1.s === 201 && c1.j.clip.seconds === 2,
    'B7-092 clip made: ' + c1.s + JSON.stringify(c1.j).slice(0, 150),
  );
  const cf = await R('GET', `/api/v1/sessions/${lastIct}/b7/clips/${c1.j.clip.id}/file`, undefined, {
    binary: true,
  });
  fs.writeFileSync('/tmp/lc-clip.webm', cf.buf);
  const cd = probe('/tmp/lc-clip.webm');
  ok(
    cf.s === 200 && cf.buf.readUInt32BE(0) === 0x1a45dfa3 && cd >= 1.9 && cd <= 3.2,
    'B7-092 downloaded file is WebM of about 2 s (ffprobe ' + cd + ')',
  );
  ok((await mk(['5-2'])).s === 400 && (await mk(['abc'])).s === 400, 'B7-092 bad ranges refused');
  ok(
    (await call(st1.token, 'GET', `/api/v1/sessions/${lastIct}/b7/clips`)).s === 403,
    'B7-092 students cannot list clips',
  );
  ok(
    fs.readdirSync(path.join(ctx.cfg.dataDir, 'clips')).every(f => !/-\d\.webm$/.test(f)),
    'B7-092 intermediate pieces cleaned up',
  );
  // B7-093 pdf
  const { analysePdf } = await import('../../src/services/b7/122-record/b7-093-pdf-text-layer-detector.js');
  const objs = (stream, dict = '') =>
    `%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n3 0 obj<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>endobj\n4 0 obj<< ${dict} /Length ${stream.length} >>\nstream\n`;
  const txt = Buffer.concat([
    Buffer.from(objs('x')),
    Buffer.from('BT /F1 12 Tf (Hello) Tj ET'),
    Buffer.from('\nendstream\nendobj\n%%EOF'),
  ]);
  const flate = Buffer.concat([
    Buffer.from(objs('x', '/Filter /FlateDecode')),
    zlib.deflateSync(Buffer.from('BT /F1 12 Tf [(Hel) 20 (lo)] TJ ET')),
    Buffer.from('\nendstream\nendobj\n%%EOF'),
  ]);
  const scan = Buffer.concat([
    Buffer.from(objs('x', '/Filter /FlateDecode')),
    zlib.deflateSync(Buffer.from('q 100 0 0 100 0 0 cm /Im0 Do Q')),
    Buffer.from(
      '\nendstream\nendobj\n5 0 obj<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /Filter /DCTDecode /Length 3 >>\nstream\nabc\nendstream\nendobj\n%%EOF',
    ),
  ]);
  ok(
    analysePdf(txt).verdict === 'has a text layer' &&
      analysePdf(flate).verdict === 'has a text layer' &&
      /scanned/.test(analysePdf(scan).verdict) &&
      analysePdf(Buffer.from('hello')).verdict === 'not a readable PDF',
    'B7-093 plain, compressed, image-only and non-PDF samples',
  );
  fs.writeFileSync('/tmp/lc-doc.txt', 'Real PDF from LibreOffice\nSecond line of text.\n');
  execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', '/tmp', '/tmp/lc-doc.txt'], {
    timeout: 90000,
  });
  const real = fs.readFileSync('/tmp/lc-doc.pdf');
  ok(
    analysePdf(real).verdict === 'has a text layer' && analysePdf(real).pages === 1,
    'B7-093 a real LibreOffice PDF has a detected text layer: ' + JSON.stringify(analysePdf(real)),
  );
  const mp = (name, buf) => {
    const m = T('materials').insert({
      sessionId: live.session.id,
      title: name,
      status: 'published',
      audience: 'all',
      versions: [],
      currentVersion: 1,
    });
    const f = ctx.matDir(m.id, 1);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, buf);
    return m;
  };
  mp('scan.pdf', scan);
  mp('text.pdf', real);
  const pc = (await R('GET', `/api/v1/sessions/${live.session.id}/b7/pdf-check`)).j.rows;
  ok(
    pc.find(r => r.title === 'scan.pdf')?.verdict.startsWith('scanned') &&
      pc.find(r => r.title === 'text.pdf')?.verdict === 'has a text layer',
    'B7-093 route classifies a class’s PDFs',
  );
  // B7-098 compression
  const big = await rawGet(ctx.port, '/js/room/stage.js', { 'accept-encoding': 'gzip' });
  const plain = await rawGet(ctx.port, '/js/room/stage.js', { 'accept-encoding': 'identity' });
  ok(
    big.h['content-encoding'] === 'gzip' &&
      zlib.gunzipSync(big.body).equals(plain.body) &&
      Number(big.h['content-length']) === big.body.length &&
      big.body.length < plain.body.length &&
      /Accept-Encoding/.test(big.h.vary || ''),
    `B7-098 page gzip ${big.body.length} B vs ${plain.body.length} B and identical after gunzip`,
  );
  const js = await rawGet(ctx.port, '/js/core/api.js', { 'accept-encoding': 'gzip' });
  ok(js.h['content-encoding'] === 'gzip', 'B7-098 script compressed');
  const adm3 = await t.login('ADM001');
  const cj = await rawGet(ctx.port, '/api/v1/b7/ops/readiness', {
    'accept-encoding': 'gzip',
    authorization: 'Bearer ' + adm3.token,
  });
  ok(
    cj.s === 200 &&
      (cj.h['content-encoding'] === 'gzip'
        ? JSON.parse(zlib.gunzipSync(cj.body)).checks.length > 5
        : cj.body.length < 1024),
    'B7-098 JSON answers compressed when over 1 KB',
  );
  const sse = await new Promise(res => {
    const q = http.request(
      {
        port: ctx.port,
        host: '127.0.0.1',
        path: `/api/v1/sessions/${live.session.id}/events`,
        headers: { 'accept-encoding': 'gzip', authorization: 'Bearer ' + tr.token },
      },
      r => {
        setTimeout(() => {
          res({ s: r.statusCode, enc: r.headers['content-encoding'], ct: r.headers['content-type'] });
          q.destroy();
        }, 300);
      },
    );
    q.end();
  });
  ok(
    sse.s === 200 && !sse.enc && /event-stream/.test(sse.ct),
    'B7-098 event stream is not compressed and still streams',
  );
  const zp = await R('GET', `/api/v1/sessions/${lastIct}/b7/evidence.zip`, undefined, { binary: true });
  ok(zp.s === 200 && zp.buf.readUInt16LE(0) === 0x4b50, 'B7-098 ZIP downloads untouched');
  ok((await A('GET', '/api/v1/b7/platform/compression')).j.compressed >= 3, 'B7-098 counters');
  // B7-099 etag
  const e1 = await rawGet(ctx.port, '/js/api.js', { 'accept-encoding': 'identity' });
  ok(/^"[0-9a-f]{20}"$/.test(e1.h.etag || ''), 'B7-099 ETag header on a script: ' + e1.h.etag);
  const e2 = await rawGet(ctx.port, '/js/api.js', {
    'if-none-match': e1.h.etag,
    'accept-encoding': 'identity',
  });
  ok(
    e2.s === 304 && e2.body.length === 0 && e2.h.etag === e1.h.etag,
    'B7-099 matching If-None-Match gets an empty 304',
  );
  const e3 = await rawGet(ctx.port, '/js/api.js', {
    'if-none-match': '"other"',
    'accept-encoding': 'identity',
  });
  ok(
    e3.s === 200 && e3.body.equals(fs.readFileSync(path.join(ctx.cfg.frontendDir, 'js/api.js'))),
    'B7-099 different tag gets the full, unmodified file',
  );
  const ea = await rawGet(ctx.port, '/api/v1/b7/ops/readiness', {
    authorization: 'Bearer ' + adm3.token,
    'accept-encoding': 'identity',
  });
  ok(!ea.h.etag, 'B7-099 API answers carry no ETag');
  const eg = await rawGet(ctx.port, '/js/api.js', { 'accept-encoding': 'gzip', 'if-none-match': e1.h.etag });
  ok(eg.s === 304 || eg.s === 200, 'B7-099 works together with compression (' + eg.s + ')');
  // B7-100 shell manifest
  const { frontendManifest } = await import('../../src/lib/b7.js');
  const sm = (await call(null, 'GET', '/api/v1/b7/platform/shell-manifest')).j;
  const fm = frontendManifest(ctx.cfg.frontendDir);
  ok(
    sm.version === fm.version &&
      sm.files.some(f => f.path === '/index.html') &&
      !sm.files.some(f => /^\/sw(-|\.)/.test(f.path)) &&
      sm.files.find(f => f.path === '/index.html').sha1 ===
        crypto
          .createHash('sha1')
          .update(fs.readFileSync(path.join(ctx.cfg.frontendDir, 'index.html')))
          .digest('hex')
          .slice(0, 12),
    'B7-100 manifest lists the real files with their fingerprints: ' + sm.files.length,
  );
  fs.writeFileSync(path.join(ctx.cfg.frontendDir, 'zz-temp.txt'), 'x');
  const fm2 = frontendManifest(ctx.cfg.frontendDir);
  fs.rmSync(path.join(ctx.cfg.frontendDir, 'zz-temp.txt'));
  ok(fm2.version !== fm.version, 'B7-100 manifest version changes when a file is added');
  // B7-101 client errors
  const ce = (tok, m) =>
    call(tok, 'POST', '/api/v1/b7/client/errors', {
      message: m,
      source: 'app.js',
      line: 10,
      stack: 'Error: x\n    at f (https://x/app.js:10:5)',
      page: '/#/class/1?token=abc',
    });
  await ce(st1.token, 'boom ' + 'y'.repeat(250));
  await ce(st1.token, 'boom ' + 'y'.repeat(250));
  await ce(st2.token, 'boom ' + 'y'.repeat(250));
  await ce(st2.token, 'other error');
  const er = (await A('GET', '/api/v1/b7/client/errors')).j.rows;
  const e = er.find(r => r.message.startsWith('boom'));
  ok(
    e &&
      e.count === 3 &&
      e.users === 2 &&
      e.message.length <= 200 &&
      er.some(r => r.message === 'other error'),
    'B7-101 same error grouped (3 times, 2 people), long text trimmed',
  );
  ok(
    (await call(st1.token, 'POST', '/api/v1/b7/client/errors', { message: '' })).s === 400,
    'B7-101 empty message refused',
  );
  let dropped = false;
  for (let i = 0; i < 25; i++) {
    const r = await ce(st1.token, 'flood ' + i);
    if (r.j.dropped) dropped = true;
  }
  ok(dropped, 'B7-101 more than 20 reports a minute are dropped');
  ok(
    (await call(st1.token, 'GET', '/api/v1/b7/client/errors')).s === 403,
    'B7-101 only admins read the list',
  );
  // B7-102 vitals
  const vp = (metrics, device = 'phone') =>
    call(null, 'POST', '/api/v1/b7/client/vitals', { metrics, device });
  await vp([1000, 2000, 3000, 4000].map(v => ({ name: 'LCP', value: v })));
  await vp([
    { name: 'CLS', value: 0.05 },
    { name: 'BOGUS', value: 5 },
    { name: 'LCP', value: -4 },
  ]);
  const vt = (await A('GET', '/api/v1/b7/client/vitals')).j.rows;
  const lcp = vt.find(r => r.metric === 'LCP' && r.device === 'phone'),
    cls = vt.find(r => r.metric === 'CLS');
  ok(
    lcp.n === 4 &&
      lcp.p75 === 3250 &&
      lcp.median === 2500 &&
      lcp.rating === 'needs improvement' &&
      cls.rating === 'good' &&
      !vt.some(r => r.metric === 'BOGUS'),
    'B7-102 p75 3250, median 2500, ratings, bad input ignored: ' + JSON.stringify(lcp),
  );
  ok(
    (
      await call(null, 'POST', '/api/v1/b7/client/vitals', {
        metrics: [{ name: 'LCP', value: 1 }],
        device: 'tablet',
      })
    ).s === 400,
    'B7-102 unknown device class refused',
  );
  let d2 = false;
  for (let i = 0; i < 35; i++) if ((await vp([{ name: 'TTFB', value: 100 }])).j.dropped) d2 = true;
  ok(d2, 'B7-102 limited to 30 posts a minute per address');
  // B7-103 version
  const vr = (await call(null, 'GET', '/api/v1/b7/platform/version')).j;
  ok(
    vr.version === frontendManifest(ctx.cfg.frontendDir).version &&
      vr.serverStartedAt < Date.now() &&
      vr.serverStartedAt > Date.now() - 600000,
    'B7-103 public version equals the front-end fingerprint',
  );
  // B7-104 transport
  await call(st1.token, 'POST', '/api/v1/b7/client/transport', { kind: 'ws', fellBack: false });
  await call(st2.token, 'POST', '/api/v1/b7/client/transport', { kind: 'sse', fellBack: true });
  await call(st2.token, 'POST', '/api/v1/b7/client/transport', { kind: 'sse', fellBack: true });
  const tp = (await A('GET', '/api/v1/b7/client/transport')).j.rows[0];
  ok(tp.ws === 1 && tp.sse === 2 && tp.fellBack === 2, 'B7-104 per-day counts: ' + JSON.stringify(tp));
  ok(
    (
      await call(st1.token, 'POST', '/api/v1/b7/client/transport', {
        kind: 'carrier-pigeon',
        fellBack: false,
      })
    ).s === 400,
    'B7-104 unknown kind refused',
  );
  const tk = await call(st1.token, 'POST', `/api/v1/sessions/${live.session.id}/b3/ws-ticket`, {});
  ok(
    tk.s === 200 && /ws\?ticket=/.test(tk.j.path),
    'B7-104 the gateway the browser module uses issues tickets',
  );
  // B7-105 / 106 PostgreSQL client against a fake server whose SCRAM side is written separately in this test
  const { scram, lit, PgClient } = await import(
    '../../src/services/b7/124-platform/b7-105-pg-wire-client.js'
  );
  const v = scram({
    password: 'pencil',
    salt: 'W22ZaJ0SNY7soEsUEjb6gQ==',
    iterations: 4096,
    clientFirstBare: 'n=user,r=rOprNGfwEbeRWgbNEkqO',
    serverFirst: 'r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096',
    clientFinalNoProof: 'c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0',
  });
  ok(
    v.proof === 'dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=' &&
      v.serverSignature === '6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=',
    'B7-105 SCRAM-SHA-256 proof and server signature equal the RFC 7677 test vector',
  );
  ok(
    lit("O'Neil") === "'O''Neil'" &&
      (() => {
        try {
          lit('a\0b');
          return false;
        } catch {
          return true;
        }
      })(),
    'B7-105 literal quoting doubles quotes and refuses NUL',
  );
  const queries = [];
  const pass = 'p@ss';
  const srv = net.createServer(sock => {
    let buf = Buffer.alloc(0),
      stage = 'startup',
      cnonce = null,
      serverFirst,
      bare,
      snonce = crypto.randomBytes(12).toString('base64'),
      salt = crypto.randomBytes(16),
      iter = 4096;
    const msg = (type, body) => {
      const h = Buffer.alloc(5);
      h[0] = type.charCodeAt(0);
      h.writeInt32BE(body.length + 4, 1);
      return Buffer.concat([h, body]);
    };
    const ready = () => sock.write(msg('Z', Buffer.from('I')));
    const rowDesc = cols => {
      const parts = [Buffer.from([0, cols.length])];
      for (const [n, oid] of cols) {
        const nb = Buffer.from(n + '\0');
        const f = Buffer.alloc(18);
        f.writeInt32BE(oid, 6);
        parts.push(nb, f);
      }
      return msg('T', Buffer.concat(parts));
    };
    const dataRow = vals => {
      const parts = [Buffer.from([0, vals.length])];
      for (const x of vals) {
        if (x === null) {
          const l = Buffer.alloc(4);
          l.writeInt32BE(-1);
          parts.push(l);
        } else {
          const b = Buffer.from(x);
          const l = Buffer.alloc(4);
          l.writeInt32BE(b.length);
          parts.push(l, b);
        }
      }
      return msg('D', Buffer.concat(parts));
    };
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (stage === 'startup') {
          if (buf.length < 4 || buf.length < buf.readInt32BE(0)) return;
          const len = buf.readInt32BE(0);
          buf = buf.subarray(len);
          const sasl = Buffer.concat([Buffer.alloc(4), Buffer.from('SCRAM-SHA-256\0\0')]);
          sasl.writeInt32BE(10, 0);
          sock.write(msg('R', sasl));
          stage = 'sasl1';
          continue;
        }
        if (buf.length < 5 || buf.length < buf.readInt32BE(1) + 1) return;
        const len = buf.readInt32BE(1),
          type = String.fromCharCode(buf[0]),
          body = buf.subarray(5, len + 1);
        buf = buf.subarray(len + 1);
        if (stage === 'sasl1' && type === 'p') {
          const e = body.indexOf(0);
          const n = body.readInt32BE(e + 1);
          const first = body.toString('utf8', e + 5, e + 5 + n);
          bare = first.slice(3);
          cnonce = /r=([^,]+)/.exec(bare)[1];
          serverFirst = `r=${cnonce}${snonce},s=${salt.toString('base64')},i=${iter}`;
          const b = Buffer.concat([Buffer.alloc(4), Buffer.from(serverFirst)]);
          b.writeInt32BE(11, 0);
          sock.write(msg('R', b));
          stage = 'sasl2';
          continue;
        }
        if (stage === 'sasl2' && type === 'p') {
          const fin = body.toString('utf8');
          const noProof = fin.slice(0, fin.lastIndexOf(',p='));
          const proof = Buffer.from(fin.slice(fin.lastIndexOf(',p=') + 3), 'base64');
          const salted = crypto.pbkdf2Sync(pass, salt, iter, 32, 'sha256');
          const H = x => crypto.createHash('sha256').update(x).digest();
          const HM = (k, x) => crypto.createHmac('sha256', k).update(x).digest();
          const ck = HM(salted, 'Client Key'),
            stored = H(ck);
          const authMsg = bare + ',' + serverFirst + ',' + noProof;
          const sig = HM(stored, authMsg);
          const recovered = Buffer.from(proof.map((b, i) => b ^ sig[i]));
          if (!H(recovered).equals(stored) || noProof !== 'c=biws,r=' + cnonce + snonce) {
            sock.write(msg('E', Buffer.from('SFATAL\0C28P01\0Mpassword authentication failed\0\0')));
            sock.end();
            return;
          }
          const ss = HM(HM(salted, 'Server Key'), authMsg).toString('base64');
          const f = Buffer.concat([Buffer.alloc(4), Buffer.from('v=' + ss)]);
          f.writeInt32BE(12, 0);
          sock.write(msg('R', f));
          const ok0 = Buffer.alloc(4);
          sock.write(msg('R', ok0));
          sock.write(msg('S', Buffer.from('server_version\x0016.1\0')));
          sock.write(msg('K', Buffer.alloc(8)));
          ready();
          stage = 'ready';
          continue;
        }
        if (stage === 'ready' && type === 'Q') {
          const sql = body.toString('utf8', 0, body.length - 1);
          queries.push(sql);
          if (/^SELECT boom$/.test(sql)) {
            sock.write(msg('E', Buffer.from('SERROR\0C42601\0Msyntax error near boom\0\0')));
          } else if (/SELECT version/.test(sql)) {
            sock.write(rowDesc([['v', 25]]));
            sock.write(dataRow(['PostgreSQL 16.1 (fake)']));
            sock.write(msg('C', Buffer.from('SELECT 1\0')));
          } else if (/SELECT types/.test(sql)) {
            sock.write(
              rowDesc([
                ['i', 23],
                ['big', 20],
                ['b', 16],
                ['j', 3802],
                ['n', 25],
              ]),
            );
            sock.write(dataRow(['42', '9007199254740993', 't', '{"a":[1,2]}', null]));
            sock.write(msg('C', Buffer.from('SELECT 1\0')));
          } else sock.write(msg('C', Buffer.from('OK\0')));
          ready();
        }
      }
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const pgurl = `postgres://lc:${encodeURIComponent(pass)}@127.0.0.1:${srv.address().port}/lcdb`;
  const c = new PgClient(pgurl);
  await c.connect();
  const vq = await c.query('SELECT version() AS v');
  ok(
    vq.rows[0].v === 'PostgreSQL 16.1 (fake)' && vq.tag === 'SELECT 1',
    'B7-105 logs in with SCRAM (verified by an independent server implementation) and runs a query',
  );
  const ty = (await c.query('SELECT types')).rows[0];
  ok(
    ty.i === 42 &&
      ty.big === '9007199254740993' &&
      ty.b === true &&
      JSON.stringify(ty.j) === '{"a":[1,2]}' &&
      ty.n === null,
    'B7-105 integers, big integers kept as text, booleans, jsonb and NULL decoded: ' + JSON.stringify(ty),
  );
  let perr = null;
  try {
    await c.query('SELECT boom');
  } catch (e) {
    perr = e;
  }
  ok(
    perr && /42601/.test(perr.message) && /syntax error/.test(perr.message),
    'B7-105 server errors become exceptions',
  );
  ok((await c.query('SELECT version() AS v')).rows.length === 1, 'B7-105 connection usable after an error');
  c.close();
  let badpw = null;
  try {
    await new PgClient(pgurl.replace('p%40ss', 'wrong')).connect();
  } catch (e) {
    badpw = e;
  }
  ok(
    badpw && /28P01|password|closed|ECONN|reset/i.test(String(badpw.message)),
    'B7-105 wrong password refused',
  );
  process.env.LC_PG_URL = pgurl;
  const pg = (await A('GET', '/api/v1/b7/platform/pg/ping')).j;
  ok(pg.ok === true && /fake/.test(pg.version), 'B7-105 admin “test connection” route works');
  queries.length = 0;
  ctx.kit.cfg('pg-replicator', {}).set({ enabled: true, batch: 50 });
  const rep = await ctx.kit.automations.get('pg-replicator').run(true);
  ok(
    rep.sent > 20 &&
      queries[0].startsWith('CREATE TABLE IF NOT EXISTS lc_rows') &&
      queries.some(q => q.startsWith('INSERT INTO lc_rows') && q.includes("'users'")),
    'B7-106 table created and rows sent: ' + JSON.stringify(rep),
  );
  ok(
    !queries.some(
      q =>
        /^kv$|refresh|token|secret/i.test(/VALUES \('([^']*)'/.exec(q)?.[1] || '') && q.startsWith('INSERT'),
    ),
    'B7-106 settings and token tables never copied',
  );
  ok(
    queries
      .filter(q => q.startsWith('INSERT'))
      .every(q => q.includes('ON CONFLICT (table_name,id) DO UPDATE') && q.includes('::jsonb')),
    'B7-106 upserts use ON CONFLICT and jsonb',
  );
  queries.length = 0;
  const uu = T('users').get(ctx.identity.ensure('ST010').id);
  T('users').update(uu.id, { name: "O'Neil Test" });
  const rep2 = await ctx.kit.automations.get('pg-replicator').run(true);
  const insq = queries.filter(q => q.startsWith('INSERT'));
  ok(
    insq.length >= 1 &&
      insq.join('').includes("O''Neil Test") &&
      insq.join('').split("'users'").length - 1 === 1,
    'B7-106 second run sends only the changed row, quote doubled',
  );
  queries.length = 0;
  T('b7_boots')
    .all()
    .forEach(r => T('b7_boots').remove(r.id));
  await ctx.kit.automations.get('pg-replicator').run(true);
  ok(
    queries.some(q => q.startsWith('DELETE FROM lc_rows') && q.includes("'b7_boots'")),
    'B7-106 removed rows are deleted in PostgreSQL',
  );
  ctx.kit.cfg('pg-replicator', {}).set({ enabled: false });
  delete process.env.LC_PG_URL;
  srv.close();
  // B7-107 SFU token
  const hs = async tok => {
    const r = await call(tok, 'POST', `/api/v1/sessions/${live.session.id}/b7/sfu-token`, {});
    return r;
  };
  ok((await hs(st1.token)).s === 501, 'B7-107 not configured: 501');
  process.env.LC_SFU_URL = 'wss://sfu.example';
  process.env.LC_SFU_KEY = 'APIkey';
  process.env.LC_SFU_SECRET = 's3cret-s3cret-s3cret';
  const sr = await hs(st1.token);
  const [h, b, sg] = sr.j.token.split('.');
  const want = crypto
    .createHmac('sha256', process.env.LC_SFU_SECRET)
    .update(h + '.' + b)
    .digest('base64url');
  const claims = JSON.parse(Buffer.from(b, 'base64url'));
  ok(
    sg === want &&
      JSON.parse(Buffer.from(h, 'base64url')).alg === 'HS256' &&
      claims.iss === 'APIkey' &&
      claims.sub === ctx.identity.ensure('ST001').id &&
      claims.video.room === 'lc-' + live.session.id &&
      claims.video.roomJoin &&
      claims.video.canSubscribe &&
      claims.video.canPublish === true &&
      claims.exp - claims.nbf > 3500 &&
      claims.exp - claims.nbf < 3700,
    'B7-107 student token: HS256 signature recomputed, room and grants correct',
  );
  const tt = (await hs(tr.token)).j;
  ok(
    JSON.parse(Buffer.from(tt.token.split('.')[1], 'base64url')).video.canPublish === true,
    'B7-107 staff may publish',
  );
  T('sessions').update(live.session.id, { status: 'paused' });
  ok(
    JSON.parse(Buffer.from((await hs(st1.token)).j.token.split('.')[1], 'base64url')).video.canPublish ===
      false,
    'B7-107 student cannot publish while the class is paused',
  );
  T('sessions').update(live.session.id, { status: 'live' });
  ok(
    (
      await call(
        W.st2.token === null ? null : (await t.login('ST030')).token,
        'POST',
        `/api/v1/sessions/${live.session.id}/b7/sfu-token`,
        {},
      )
    ).s === 403,
    'B7-107 a person outside the class gets no token',
  );
  delete process.env.LC_SFU_URL;
  delete process.env.LC_SFU_KEY;
  delete process.env.LC_SFU_SECRET;
  // B7-108 network type
  const nt = (tok, type, saveData) =>
    call(tok, 'POST', `/api/v1/sessions/${live.session.id}/b7/network-type`, {
      type,
      saveData,
      downlink: 1.5,
    });
  const st3 = await t.login('ST003');
  await nt(st1.token, '4g', false);
  ok(
    (await R('GET', `/api/v1/sessions/${live.session.id}/b7/network-type`)).j.summary.suggestion.startsWith(
      'Connections look adequate',
    ),
    'B7-108 one fast student: adequate',
  );
  await nt(st2.token, '3g', false);
  await nt(st3.token, '4g', true);
  const nsum = (await R('GET', `/api/v1/sessions/${live.session.id}/b7/network-type`)).j.summary;
  ok(
    nsum.students === 3 &&
      nsum['3g'] === 1 &&
      nsum['4g'] === 2 &&
      nsum.dataSaver === 1 &&
      /audio and slides/.test(nsum.suggestion),
    'B7-108 mix counted and suggestion given at 2 of 3 slow/saver: ' + JSON.stringify(nsum),
  );
  ok((await nt(st1.token, 'warp', false)).s === 400, 'B7-108 unknown type refused');
  ok(
    (await call(st1.token, 'GET', `/api/v1/sessions/${live.session.id}/b7/network-type`)).s === 403,
    'B7-108 students cannot read the mix',
  );
}
