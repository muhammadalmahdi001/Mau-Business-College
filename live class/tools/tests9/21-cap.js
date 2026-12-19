// Known-answer tests for B9-120..B9-135 (capabilities).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { mkClass, ended, mkAtt } from '../lib/mk8.js';
import { isolate, past, rowOf } from '../lib/iso9.js';
import { sign } from '../../src/services/b9/312-capab/b9-128-signed-recording-upload-ticket.js';
import { plan } from '../../src/services/b9/312-capab/b9-123-media-architecture-decision.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1 } = W;
  isolate(ctx);
  const uid = e => ctx.identity.ensure(e).id;
  const G = (p, tok = adm.token) => call(tok, 'GET', p);
  const P = (p, b, tok = adm.token) => call(tok, 'POST', p, b);
  const aud = await t.login('AUD001');
  const st2 = await t.login('ST002');
  // B9-120 material access
  const cls = mkClass(ctx, { title: 'Files', lead: 'TR001' });
  const s = ended(ctx, cls, past(3));
  const M = ctx.db
    .t('materials')
    .insert({ sessionId: s.id, title: 'Notes.pdf', status: 'published', versions: [] });
  const roster = ctx.kit.rosterOf(s).filter(u => ctx.kit.user(u)?.role === 'student');
  for (const u of roster.slice(0, 2))
    ctx.db.t('material_access').insert({ materialId: M.id, userId: u, ts: Date.now() - 1000 });
  let r = (await G('/api/v1/b9/cap/material-access')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].opened === 2 &&
      r.rows[0].roster === roster.length &&
      r.rows[0].notOpened.split(', ').length === Math.min(5, roster.length - 2),
    'B9-120 2 of ' + roster.length + ' opened the file: ' + JSON.stringify(r.rows[0]),
  );
  // B9-121 key custody
  r = (await G('/api/v1/b9/cap/keys')).j;
  ok(
    r.rows.length === 6 && r.rows.every(x => x.status === 'no owner recorded'),
    'B9-121 six keys, none with an owner',
  );
  const rec = await P('/api/v1/b9/cap/keys', {
    key: 'tokenSecret',
    owner: 'Grace Admin, system owner',
    rotated: 'yes',
    rotateEveryDays: 90,
    reason: 'drill rotation',
  });
  r = (await G('/api/v1/b9/cap/keys')).j;
  const tk = rowOf(r.rows, 'key', 'tokenSecret');
  ok(
    rec.s === 200 &&
      tk.status === 'in date' &&
      tk.dueInDays >= 89 &&
      tk.dueInDays <= 90 &&
      tk.owner.startsWith('Grace'),
    'B9-121 rotation recorded, due in 90 days: ' + JSON.stringify(tk),
  );
  ok(
    (await P('/api/v1/b9/cap/keys', { key: 'nokey', owner: 'Someone', reason: 'x'.repeat(8) })).s === 400 &&
      (await P('/api/v1/b9/cap/keys', { key: 'tokenSecret', owner: 'Mallory', reason: 'trying' }, tr.token))
        .s === 403,
    'B9-121 unknown key and trainer refused',
  );
  const kr = ctx.db.t('b9_keys').find(x => x.key === 'tokenSecret');
  ctx.db.t('b9_keys').update(kr.id, { lastRotatedAt: Date.now() - 100 * 86400000 });
  ok(
    rowOf((await G('/api/v1/b9/cap/keys')).j.rows, 'key', 'tokenSecret').status === 'rotation overdue',
    'B9-121 100 days on a 90-day interval is overdue',
  );
  await P('/api/v1/b9/cap/keys/revoke', { key: 'inviteSecret', reason: 'suspected exposure' });
  ok(
    rowOf((await G('/api/v1/b9/cap/keys')).j.rows, 'key', 'inviteSecret').status === 'revoked',
    'B9-121 revoked',
  );
  const pd = await G('/api/v1/b9/cap/keys/procedure');
  ok(
    pd.s === 200 &&
      pd.j.includes('tokenSecret') &&
      pd.j.includes('ledgerKey') &&
      !pd.j.includes(ctx.cfg.secrets.tokenSecret),
    'B9-121 procedure document never contains a key value',
  );
  // B9-122 findings
  const f1 = await P(
    '/api/v1/b9/cap/findings',
    {
      title: 'Reflected XSS on a search page',
      severity: 'critical',
      source: 'Penetration test 2026',
      owner: 'Dev lead',
    },
    aud.token,
  );
  ok(f1.s === 201 || f1.s === 200, 'B9-122 auditor adds a finding');
  const id = f1.j.result.id;
  ok(f1.j.result.dueDays === 7, 'B9-122 critical is due in 7 days');
  const h = crypto.createHash('sha256').update('retest evidence').digest('hex');
  ok(
    (
      await P(
        '/api/v1/b9/cap/findings/close',
        { id, outcome: 'fixed', retester: 'Acme', evidenceSha256: 'short' },
        aud.token,
      )
    ).s === 400,
    'B9-122 closing without a proper evidence hash refused',
  );
  const nf = await P(
    '/api/v1/b9/cap/findings/close',
    { id, outcome: 'not_fixed', retester: 'Acme', evidenceSha256: h },
    aud.token,
  );
  ok(
    nf.j.result.closed === false && ctx.db.t('b9_findings').get(id).closedAt === null,
    'B9-122 a failed retest keeps it open',
  );
  const fx = await P(
    '/api/v1/b9/cap/findings/close',
    { id, outcome: 'fixed', retester: 'Acme', evidenceSha256: h },
    aud.token,
  );
  ok(
    fx.j.result.closed === true &&
      (
        await P(
          '/api/v1/b9/cap/findings/close',
          { id, outcome: 'fixed', retester: 'Acme', evidenceSha256: h },
          aud.token,
        )
      ).s === 409,
    'B9-122 fixed + evidence closes it once',
  );
  ctx.db.t('b9_findings').insert({
    title: 'Old high finding',
    severity: 'high',
    source: 'scan',
    owner: 'Ops',
    foundAt: Date.now() - 40 * 86400000,
    closedAt: null,
  });
  r = (await G('/api/v1/b9/cap/findings')).j;
  ok(
    rowOf(r.rows, 'title', 'Old high finding').status === 'OVERDUE' &&
      rowOf(r.rows, 'title', 'Old high finding').daysLeft === -10,
    'B9-122 a 40-day-old high finding is 10 days overdue',
  );
  // B9-123 media architecture
  const p1 = plan({ students: 30, publishers: 2, kbps: 600, uplinkKbps: 2000 });
  ok(
    p1.options[0].perPublisherUplinkKbps === 18600 &&
      p1.options[0].publisherFits === false &&
      p1.options[1].serverEgressMbps === 36 &&
      p1.recommendation === 'sfu',
    'B9-123 30 watchers: mesh needs 18,600 kbps, relay egress 36 Mbps → relay',
  );
  const p2 = plan({ students: 3, publishers: 1, kbps: 400, uplinkKbps: 2000 });
  ok(
    p2.recommendation === 'mesh' &&
      p2.maxMeshParticipants === 5 &&
      p2.options[0].perPublisherUplinkKbps === 1200,
    'B9-123 small class → mesh, max 5',
  );
  r = (await G('/api/v1/b9/cap/media-architecture?students=30&publishers=2')).j;
  ok(r.recommendation === 'sfu', 'B9-123 route agrees');
  const rd = await G('/api/v1/b9/cap/media-architecture/record?students=30');
  ok(rd.s === 200 && /Decision: SFU/.test(rd.j), 'B9-123 decision record text');
  // B9-124 portability
  r = (await G('/api/v1/b9/cap/portability')).j;
  ok(
    rowOf(r.rows, 'item', 'third-party dependencies').detail.startsWith('none') &&
      rowOf(r.rows, 'area', 'Outside connections') &&
      r.rows.filter(x => x.area === 'Exit checklist').length === 5,
    'B9-124 no third-party packages, exit checklist of 5: ' + r.summary,
  );
  // B9-125 media provider settings
  ok(
    (await call(adm.token, 'PUT', '/api/v1/b9/cap/media/settings', { mode: 'mesh', stun: 'http://bad' }))
      .s === 400 &&
      (await call(adm.token, 'PUT', '/api/v1/b9/cap/media/settings', { mode: 'sfu' })).s === 400 &&
      (
        await call(adm.token, 'PUT', '/api/v1/b9/cap/media/settings', {
          mode: 'mesh',
          turn: 'stun:x.example.com:3478',
        })
      ).s === 400,
    'B9-125 bad ICE url, relay without address and a turn list holding a stun url all refused',
  );
  const secret = 'turn-shared-secret-123456';
  const sv = await call(adm.token, 'PUT', '/api/v1/b9/cap/media/settings', {
    mode: 'mesh',
    stun: 'stun:stun.example.com:3478',
    turn: 'turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349',
    turnSecret: secret,
  });
  ok(sv.s === 200, 'B9-125 valid settings saved');
  const ice = (await G('/api/v1/b9/cap/media/ice', st1.token)).j.result;
  const cr = ice.iceServers.find(x => x.credential);
  ok(
    ice.mode === 'mesh' &&
      cr &&
      Number(cr.username.split(':')[0]) > Date.now() / 1000 &&
      cr.credential === crypto.createHmac('sha1', secret).update(cr.username).digest('base64') &&
      cr.username.endsWith(':' + uid('ST001')) &&
      !JSON.stringify(ice).includes(secret),
    'B9-125 student gets an expiring credential equal to HMAC-SHA1(secret, user) and never the secret',
  );
  ok(
    (await G('/api/v1/b9/cap/media/settings')).j.result.turnSecretSet === true &&
      (await G('/api/v1/b9/cap/media/settings', st1.token)).s === 403,
    'B9-125 secret flagged as set, settings admin-only',
  );
  const ts = await P('/api/v1/b9/cap/media/test', {});
  ok(
    ts.s === 200 && ts.j.rows.length === 3 && ts.j.rows.every(x => typeof x.ok === 'boolean'),
    'B9-125 reachability test answers for each server (unreachable here: no network)',
  );
  // B9-126 / 131 run as drills in 20-proof
  // B9-127 release manifest
  r = (await G('/api/v1/b9/cap/release')).j.result;
  ok(
    r.state === 'no release recorded' && /^[0-9a-f]{64}$/.test(r.treeHash) && r.files > 500,
    'B9-127 no release yet, tree hash over ' + r.files + ' files',
  );
  const rr = await P('/api/v1/b9/cap/release', { notes: 'First recorded release' });
  ok(rr.s === 200 && rr.j.result.treeHash === r.treeHash, 'B9-127 recorded with the same hash');
  ok((await G('/api/v1/b9/cap/release')).j.result.state === 'clean', 'B9-127 clean after recording');
  const tmp = path.join(
    path.dirname(decodeURIComponent(new URL(import.meta.url).pathname)),
    '../../frontend/js/live/b9-test-tmp.js',
  );
  fs.writeFileSync(tmp, '// temp');
  try {
    const ch = (await G('/api/v1/b9/cap/release')).j.result;
    ok(
      ch.state === 'changed' &&
        ch.changed.added === 1 &&
        ch.changed.sample.includes('frontend/js/live/b9-test-tmp.js'),
      'B9-127 a new file makes the state “changed”: ' + JSON.stringify(ch.changed),
    );
  } finally {
    fs.rmSync(tmp);
  }
  ok((await G('/api/v1/b9/cap/release')).j.result.state === 'clean', 'B9-127 clean again');
  ok((await P('/api/v1/b9/cap/release', { notes: 'x' }, tr.token)).s === 403, 'B9-127 trainer refused');
  // B9-128 signed upload ticket
  const live = W.live.session;
  const lead = ctx.db.t('users').get(ctx.kit.leadIdOf(live));
  const leadTok = (await t.login(lead.externalId)).token;
  const recRow = ctx.db.t('recordings').insert({
    sessionId: live.id,
    state: 'recording',
    startedBy: lead.id,
    chunks: [],
    startedAt: Date.now(),
  });
  const tk2 = await P('/api/v1/b9/cap/rec-ticket', { sessionId: live.id, recordingId: recRow.id }, leadTok);
  ok(tk2.s === 200 && tk2.j.result.ticket.includes('.'), 'B9-128 initiator gets a ticket');
  const ticket = tk2.j.result.ticket;
  ok(
    (await P('/api/v1/b9/cap/rec-ticket', { sessionId: live.id, recordingId: recRow.id }, st1.token)).s ===
      403 &&
      (await P('/api/v1/b9/cap/rec-ticket', { sessionId: live.id, recordingId: recRow.id }, adm.token)).s ===
        403,
    'B9-128 students and other staff cannot issue one',
  );
  const ing = (n, buf, tkt) =>
    fetch(`http://127.0.0.1:${ctx.port}/api/v1/b9/cap/rec-ingest/${n}`, {
      method: 'PUT',
      headers: { 'x-upload-ticket': tkt, 'content-type': 'application/octet-stream' },
      body: buf,
    }).then(async x => ({ s: x.status, j: await x.json().catch(() => ({})) }));
  const a1 = await ing(0, Buffer.from('chunk-zero-bytes'), ticket);
  ok(
    a1.s === 200 &&
      a1.j.size === 16 &&
      ctx.db.t('recordings').get(recRow.id).chunks[0].via === 'ticket' &&
      fs.existsSync(path.join(ctx.recDir(recRow.id), '0.part')),
    'B9-128 chunk stored with no login, flagged via ticket',
  );
  ok(
    (await ing(0, Buffer.from('chunk-zero-bytes'), ticket)).j.duplicate === true &&
      (await ing(0, Buffer.from('different'), ticket)).s === 409,
    'B9-128 same chunk twice is a duplicate, different bytes 409',
  );
  ok(
    (await ing(1, Buffer.from('x'), ticket.slice(0, -2) + 'AA')).s === 401 &&
      (await ing(1, Buffer.from('x'), 'garbage')).s === 401 &&
      (await ing(1, Buffer.from('x'), '')).s === 401,
    'B9-128 tampered, malformed and missing tickets get 401',
  );
  const expired = sign(ctx.cfg.secrets.linkSecret + ':rec-ticket', {
    sid: live.id,
    rid: recRow.id,
    uid: lead.id,
    exp: Date.now() - 1000,
    maxChunk: 100,
    maxBytes: 100,
  });
  ok((await ing(1, Buffer.from('x'), expired)).s === 401, 'B9-128 expired ticket refused');
  const small = sign(ctx.cfg.secrets.linkSecret + ':rec-ticket', {
    sid: live.id,
    rid: recRow.id,
    uid: lead.id,
    exp: Date.now() + 60000,
    maxChunk: 2,
    maxBytes: 4,
  });
  ok(
    (await ing(5, Buffer.from('x'), small)).s === 400 &&
      (await ing(1, Buffer.from('too-long'), small)).s === 413,
    'B9-128 chunk number and size limits in the ticket enforced',
  );
  ctx.db.t('recordings').update(recRow.id, { state: 'complete' });
  ok((await ing(2, Buffer.from('late'), ticket)).s === 409, 'B9-128 closed recording refuses uploads');
  const ck = await call(
    leadTok,
    'GET',
    '/api/v1/b9/cap/rec-ticket/check?ticket=' + encodeURIComponent(ticket),
  );
  ok(
    ck.j.result.valid === true && ck.j.result.recordingId === recRow.id,
    'B9-128 check route reads the ticket',
  );
  // B9-129 A/V sync
  const base = '/api/v1/sessions/' + live.id + '/b9/av-sync';
  const lv = await t.login('ST001');
  ok(
    (await P(base, { offsetMs: 200, samples: 20 }, lv.token)).j.verdict === 'audio late' &&
      (await P(base, { offsetMs: -60, samples: 20 }, lv.token)).j.verdict === 'audio early' &&
      (await P(base, { offsetMs: 10, samples: 20 }, lv.token)).j.verdict === 'ok' &&
      (await P(base, { offsetMs: 9000, samples: 1 }, lv.token)).s === 400,
    'B9-129 ITU window: +200 late, −60 early, +10 ok, 9000 refused',
  );
  r = (await G('/api/v1/b9/cap/av-sync?sessionId=' + live.id, tr.token)).j;
  const av = rowOf(r.rows, 'name', ctx.kit.userName(uid('ST001')));
  ok(
    av && av.samples === 3 && av.medianMs === 10 && av.outsidePct === 66.7 && av.verdict === 'ok',
    'B9-129 3 samples, median 10 ms, 2 of 3 outside the window: ' + JSON.stringify(av),
  );
  ok((await G('/api/v1/b9/cap/av-sync', st1.token)).s === 403, 'B9-129 students cannot read the table');
  // B9-130 topology
  r = (await G('/api/v1/b9/cap/process-topology')).j;
  ok(
    r.rows.length === 8 &&
      rowOf(r.rows, 'part', 'Read-only HTTP routes').count > 300 &&
      rowOf(r.rows, 'part', 'Store tables').count > 40,
    'B9-130 ' + r.summary,
  );
  // B9-132 browser matrix
  const chrome =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    edge = chrome + ' Edg/119.0.0.0',
    safari =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1 Safari/605.1.15';
  const full = {
    webrtc: true,
    mediaRecorder: true,
    eventSource: true,
    webCrypto: true,
    indexedDb: true,
    fetchStreams: true,
    esModules: true,
    screenCapture: true,
  };
  ok(
    (await P('/api/v1/b9/cap/browser-matrix', { ua: chrome, features: full }, st1.token)).j.family ===
      'Chrome' &&
      (await P('/api/v1/b9/cap/browser-matrix', { ua: edge, features: full }, st2.token)).j.family === 'Edge',
    'B9-132 Chrome and Edge told apart',
  );
  const sf = await P(
    '/api/v1/b9/cap/browser-matrix',
    { ua: safari, features: { ...full, webrtc: false, screenCapture: false } },
    aud.token,
  );
  ok(
    sf.j.family === 'Safari' &&
      sf.j.version === 14 &&
      sf.j.supported === false &&
      sf.j.missing.join() === 'webrtc',
    'B9-132 Safari 14 without WebRTC is unsupported',
  );
  r = (await G('/api/v1/b9/cap/browser-matrix', tr.token)).j;
  ok(
    rowOf(r.rows, 'browser', 'Chrome 120').fullPct === 100 &&
      rowOf(r.rows, 'browser', 'Safari 14').fullPct === 0 &&
      /webrtc ×1/.test(rowOf(r.rows, 'browser', 'Safari 14').missing) &&
      /screenCapture ×1/.test(rowOf(r.rows, 'browser', 'Safari 14').optionalMissing),
    'B9-132 matrix: ' + r.summary,
  );
  // B9-133 performance
  const lowR = await P(
    '/api/v1/b9/cap/device-budget',
    { longTaskMsPerMin: 2000, droppedFramePct: 10, memoryGb: 2, cores: 4 },
    st1.token,
  );
  const hiR = await P(
    '/api/v1/b9/cap/device-budget',
    { longTaskMsPerMin: 100, droppedFramePct: 5, memoryGb: 8, cores: 8 },
    st2.token,
  );
  ok(
    lowR.j.class === 'low' &&
      lowR.j.struggling === true &&
      hiR.j.class === 'high' &&
      hiR.j.struggling === false,
    'B9-133 2 GB device losing 2 s a minute is low and struggling; 8 GB/8 cores is high and fine',
  );
  r = (await G('/api/v1/b9/cap/device-budget', tr.token)).j;
  ok(
    rowOf(r.rows, 'class', 'low').strugglingPct === 100 && rowOf(r.rows, 'class', 'high').strugglingPct === 0,
    'B9-133 ' + r.summary,
  );
  ok(
    (await P('/api/v1/b9/cap/device-budget', { longTaskMsPerMin: 1, droppedFramePct: 500 }, st1.token)).s ===
      400,
    'B9-133 out-of-range report refused',
  );
  // B9-134 accessibility
  ok(
    (
      await P(
        '/api/v1/b9/cap/a11y',
        { screen: 'home', counts: { imgNoAlt: 3, buttonNoName: 1, bogus: 99 } },
        st1.token,
      )
    ).j.total === 4,
    'B9-134 unknown check names ignored, total 4',
  );
  r = (await G('/api/v1/b9/cap/a11y', tr.token)).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].screen === 'home' &&
      r.rows[0].faults === 4 &&
      r.rows[0].worst === 'imgNoAlt ×3',
    'B9-134 ' + JSON.stringify(r.rows),
  );
  ok((await G('/api/v1/b9/cap/a11y', st1.token)).s === 403, 'B9-134 students cannot read the table');
  // B9-135 annotations
  const mat = ctx.db
    .t('materials')
    .insert({ sessionId: s.id, title: 'Slides.pdf', status: 'published', versions: [] });
  const an = (b, tok) => P('/api/v1/b9/cap/annotations', { materialId: mat.id, page: 1, ...b }, tok);
  const pv = await an({ kind: 'highlight', layer: 'private', x: 0.1, y: 0.1, w: 0.3, h: 0.05 }, st1.token);
  const cl = await an(
    { kind: 'note', layer: 'class', x: 0.5, y: 0.5, text: 'Check this formula' },
    st2.token,
  );
  const trn = await an({ kind: 'highlight', layer: 'trainer', x: 0.2, y: 0.4, w: 0.5, h: 0.1 }, tr.token);
  ok(
    [pv, cl, trn].every(x => x.s === 201),
    'B9-135 three layers created: ' + [pv.s, cl.s, trn.s],
  );
  ok(
    (await an({ kind: 'highlight', layer: 'trainer', x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, st1.token)).s === 403,
    'B9-135 student cannot write the trainer layer',
  );
  ok(
    (await an({ kind: 'highlight', layer: 'class', x: 0.9, y: 0.1, w: 0.3, h: 0.1 }, st1.token)).s === 400 &&
      (
        await an(
          {
            kind: 'ink',
            layer: 'class',
            x: 0,
            y: 0,
            points: [
              [0, 0],
              [2, 3],
            ],
          },
          st1.token,
        )
      ).s === 400 &&
      (await an({ kind: 'note', layer: 'class', x: 0.1, y: 0.1 }, st1.token)).s === 400,
    'B9-135 rectangle off the page, ink out of range and note without text refused',
  );
  const l1 = (await G('/api/v1/b9/cap/annotations?materialId=' + mat.id, st1.token)).j,
    l2 = (await G('/api/v1/b9/cap/annotations?materialId=' + mat.id, st2.token)).j;
  ok(
    l1.rows.length === 3 && l2.rows.length === 2 && !l2.rows.some(x => x.layer === 'private'),
    'B9-135 ST001 sees 3 (own private + class + trainer), ST002 sees 2 (never the private one)',
  );
  const svg = await G(
    '/api/v1/b9/cap/annotations/svg?materialId=' + mat.id + '&page=1&width=1000&height=500',
    st2.token,
  );
  ok(
    svg.s === 200 &&
      /<svg[^>]+width="1000"/.test(svg.j) &&
      (svg.j.match(/<rect/g) || []).length === 1 &&
      /Check this formula/.test(svg.j),
    'B9-135 SVG overlay for ST002: trainer highlight + class note, no private one',
  );
  ok(
    (await call(st2.token, 'DELETE', '/api/v1/b9/cap/annotations/' + pv.j.result.id)).s === 403 &&
      (await call(tr.token, 'DELETE', '/api/v1/b9/cap/annotations/' + pv.j.result.id)).s === 403 &&
      (await call(tr.token, 'DELETE', '/api/v1/b9/cap/annotations/' + cl.j.result.id)).s === 200 &&
      (await call(st1.token, 'DELETE', '/api/v1/b9/cap/annotations/' + pv.j.result.id)).s === 200,
    'B9-135 only the owner removes a private annotation; staff may remove a class one',
  );
}
