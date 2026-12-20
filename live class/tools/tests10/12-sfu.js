// Tests for B10-018..B10-021 (media server grants, adapter, egress, browser client) against local stand-ins of the media server, its webhook sender, object storage and the client library.
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { jwt, jwtVerify, verifyWebhook } from '../../src/lib/b10-livekit.js';
import { grantsFor } from '../../src/services/b10/411-media/b10-018-sfu-source-grants.js';
import { egressBody } from '../../src/services/b10/411-media/b10-020-sfu-egress-recorder.js';
import { run } from '../../src/lib/b10-ffmpeg.js';
import { mkLive, mkClass, ended } from '../lib/mk8.js';
const KEY = 'APIkeyTest',
  SEC = 'sfu-secret-0123456789abcdef0123456789';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr } = W;
  const P = (p, b, tok = adm.token) => call(tok, 'POST', p, b);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 8000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try {
        const v = await f();
        if (v) return v;
      } catch {}
      await sleep(100);
    }
    return null;
  };
  const uid = e => ctx.identity.ensure(e).id;
  // ---- stand-in media server (Twirp) that records every call and checks the token
  const calls = [];
  let participants = [];
  const sfu = http
    .createServer((q, res) => {
      const ch = [];
      q.on('data', c => ch.push(c));
      q.on('end', () => {
        const body = ch.length ? JSON.parse(Buffer.concat(ch)) : {};
        const claims = jwtVerify(SEC, (q.headers.authorization || '').replace('Bearer ', ''));
        const m = /\/twirp\/livekit\.(\w+)\/(\w+)/.exec(q.url);
        calls.push({ service: m?.[1], method: m?.[2], body, claims });
        if (!claims || claims.iss !== KEY) {
          res.writeHead(401);
          return res.end('{"msg":"bad token"}');
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        const out =
          m[2] === 'ListRooms'
            ? { rooms: [{ name: 'lc-x', num_participants: 3 }] }
            : m[2] === 'ListParticipants'
              ? { participants }
              : m[2] === 'StartRoomCompositeEgress'
                ? { egress_id: 'EG_TEST1' }
                : {};
        res.end(JSON.stringify(out));
      });
    })
    .listen(0);
  await new Promise(o => sfu.on('listening', o));
  const sfuUrl = 'http://127.0.0.1:' + sfu.address().port;
  const saveSettings = v => {
    const K = ctx.db.t('kv');
    K.get('b9:media') ? K.update('b9:media', { v }) : K.insert({ id: 'b9:media', v });
  };
  Object.assign(process.env, { LC_SFU_KEY: KEY, LC_SFU_SECRET: SEC });
  delete process.env.LC_SFU_URL;
  // ---- B10-018 grants
  const stud = { relation: 'student', status: 'live', active: true, can: k => k !== 'screen' };
  const g1 = grantsFor(stud);
  ok(
    g1.canPublish &&
      g1.canPublishSources.join() === 'microphone,camera' &&
      !g1.hidden &&
      !g1.roomAdmin &&
      !g1.canPublishData,
    'B10-018 student: microphone and camera only',
  );
  ok(
    grantsFor({ ...stud, status: 'ended' }).canPublish === false &&
      grantsFor({ ...stud, relation: 'observer' }).hidden === true &&
      grantsFor({ ...stud, relation: 'observer' }).canPublish === false &&
      grantsFor({ ...stud, can: () => false }).canPublish === false,
    'B10-018 ended class, observer and a fully locked student cannot publish',
  );
  const lead = grantsFor({ relation: 'lead', status: 'live', active: true, can: () => true });
  ok(
    lead.roomAdmin && lead.canPublishSources.includes('screen_share') && lead.canPublishData,
    'B10-018 lead: all sources, room admin',
  );
  const live = W.live.session;
  const S = `/api/v1/sessions/${live.id}`;
  const leadExt = ctx.db.t('users').get(ctx.kit.leadIdOf(live)).externalId;
  const leadTok = (await t.login(leadExt)).token;
  const st1 = W.st1;
  ok(
    (await P(`${S}/b10/sfu-grant`, {}, st1.token)).s === 501,
    'B10-018 without a media-server address the answer is 501',
  );
  saveSettings({ mode: 'sfu', sfuUrl, iceServers: [], turnUrls: [], credentialTtlSec: 3600 });
  let r = await P(`${S}/b10/sfu-grant`, {}, st1.token);
  const c1 = jwtVerify(SEC, r.j.token);
  ok(
    r.s === 200 &&
      c1 &&
      c1.iss === KEY &&
      c1.sub === uid('ST001') &&
      c1.video.room === 'lc-' + live.id &&
      c1.video.canPublishSources.includes('microphone') &&
      !c1.video.canPublishSources.includes('screen_share') &&
      /^ws:/.test(r.j.url) &&
      jwtVerify('wrong-secret', r.j.token) === null,
    'B10-018 student token verifies, names the room and identity, no screen share: ' +
      JSON.stringify(c1?.video),
  );
  await call(leadTok, 'PUT', `${S}/media/permissions/${uid('ST001')}`, { mic: false });
  r = await P(`${S}/b10/sfu-grant`, {}, st1.token);
  ok(
    !jwtVerify(SEC, r.j.token).video.canPublishSources.includes('microphone'),
    'B10-018 locking the microphone in the room removes it from the next token',
  );
  await call(leadTok, 'PUT', `${S}/media/permissions/${uid('ST001')}`, { mic: true });
  r = await P(`${S}/b10/sfu-grant`, {}, leadTok);
  ok(jwtVerify(SEC, r.j.token).video.roomAdmin === true, "B10-018 the lead's token carries room admin");
  // ---- B10-019 adapter
  participants = [
    { identity: 'user-not-a-member', tracks: [] },
    {
      identity: uid('ST001'),
      tracks: [
        { sid: 'TR_a', type: 'AUDIO', muted: false },
        { sid: 'TR_v', type: 'VIDEO', muted: false },
      ],
    },
  ];
  await call(leadTok, 'PUT', `${S}/media/permissions/${uid('ST001')}`, { mic: false });
  calls.length = 0;
  r = await P(`${S}/b10/sfu-sync`, {}, leadTok);
  const rm = calls.find(c => c.method === 'RemoveParticipant'),
    mu = calls.find(c => c.method === 'MutePublishedTrack');
  ok(
    r.s === 200 &&
      r.j.result.removed.join() === 'user-not-a-member' &&
      r.j.result.muted.join() === uid('ST001') &&
      rm.body.identity === 'user-not-a-member' &&
      rm.body.room === 'lc-' + live.id &&
      mu.body.track_sid === 'TR_a' &&
      mu.body.muted === true &&
      !calls.some(c => c.body.track_sid === 'TR_v') &&
      calls.every(c => c.claims.video.roomAdmin),
    'B10-019 sync removes the outsider, mutes only the locked microphone, calls are signed with admin rights',
  );
  await call(leadTok, 'PUT', `${S}/media/permissions/${uid('ST001')}`, { mic: true });
  ok((await P(`${S}/b10/sfu-sync`, {}, st1.token)).s === 403, 'B10-019 a student cannot sync');
  r = await call(adm.token, 'GET', '/api/v1/b10/media/sfu/status');
  ok(
    r.j.result.reachable === true && r.j.result.rooms[0].participants === 3,
    'B10-019 status lists the rooms the server reports',
  );
  const sess = mkClass(ctx, { title: 'SFU lifecycle', lead: 'TR001' });
  const s2 = ctx.db.t('sessions').insert({
    classId: sess.id,
    status: 'live',
    plannedStart: Date.now(),
    plannedEnd: Date.now() + 36e5,
    actualStart: Date.now(),
  });
  calls.length = 0;
  ctx.bus.emit('session.state', { session: s2, from: 'scheduled', to: 'live' });
  const cr = await until(() => calls.find(c => c.method === 'CreateRoom'));
  ok(
    cr &&
      cr.body.name === 'lc-' + s2.id &&
      cr.body.max_participants === ctx.cfg.hardLimit + 2 &&
      cr.body.empty_timeout === 300,
    'B10-019 going live creates the room capped at the seat limit plus two staff places',
  );
  ctx.bus.emit('membership', { sessionId: s2.id, userId: 'uX', state: 'removed' });
  ok(
    await until(() =>
      calls.find(
        c => c.method === 'RemoveParticipant' && c.body.identity === 'uX' && c.body.room === 'lc-' + s2.id,
      ),
    ),
    'B10-019 a removed member is removed from the media server',
  );
  ctx.bus.emit('session.state', { session: s2, from: 'live', to: 'ended' });
  ok(
    await until(() => calls.find(c => c.method === 'DeleteRoom' && c.body.room === 'lc-' + s2.id)),
    'B10-019 ending the class deletes the room',
  );
  // ---- B10-020 egress
  const mp4 = path.join(ctx.cfg.dataDir, 'egress-src.mp4');
  await run([
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=160x120:rate=10:duration=2',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=300:duration=2',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    mp4,
  ]);
  const mp4buf = fs.readFileSync(mp4);
  const s3 = http
    .createServer((q, res) => {
      if (!/^AWS4-HMAC-SHA256/.test(q.headers.authorization || '')) {
        res.writeHead(403);
        return res.end();
      }
      res.writeHead(200, { 'content-length': mp4buf.length });
      res.end(mp4buf);
    })
    .listen(0);
  await new Promise(o => s3.on('listening', o));
  Object.assign(process.env, {
    LC_SFU_EGRESS_S3_ENDPOINT: 'http://127.0.0.1:' + s3.address().port,
    LC_SFU_EGRESS_S3_BUCKET: 'rec',
    LC_SFU_EGRESS_S3_REGION: 'eu-west-1',
    LC_SFU_EGRESS_S3_ACCESS_KEY: 'AK',
    LC_SFU_EGRESS_S3_SECRET_KEY: 'SK',
  });
  const bd = egressBody('lc-1', 'k/x.mp4', {
    accessKey: 'AK',
    secretKey: 'SK',
    region: 'r',
    bucket: 'b',
    endpoint: 'http://e',
    pathStyle: true,
  });
  ok(
    bd.room_name === 'lc-1' &&
      bd.file_outputs[0].s3.bucket === 'b' &&
      bd.file_outputs[0].filepath === 'k/x.mp4',
    'B10-020 egress request body',
  );
  const rq = mkClass(ctx, { title: 'Required rec', lead: 'TR001' });
  ctx.db.t('classes').update(rq.id, { policy: { ...rq.policy, recording: 'required' } });
  const s3s = ctx.db.t('sessions').insert({
    classId: rq.id,
    status: 'live',
    plannedStart: Date.now(),
    plannedEnd: Date.now() + 36e5,
    actualStart: Date.now(),
  });
  const opt = mkClass(ctx, { title: 'Optional rec', lead: 'TR001' });
  const s4 = ctx.db.t('sessions').insert({
    classId: opt.id,
    status: 'live',
    plannedStart: Date.now(),
    plannedEnd: Date.now() + 36e5,
    actualStart: Date.now(),
  });
  calls.length = 0;
  ctx.bus.emit('session.state', { session: s4, to: 'live' });
  await sleep(300);
  ok(
    !calls.some(c => c.method === 'StartRoomCompositeEgress'),
    'B10-020 a class without required recording is not recorded by the server',
  );
  ctx.bus.emit('session.state', { session: s3s, to: 'live' });
  const se = await until(() => calls.find(c => c.method === 'StartRoomCompositeEgress'));
  const rec = await until(() => ctx.db.t('recordings').find(x => x.sessionId === s3s.id && x.serverEgress));
  ok(
    se &&
      se.body.room_name === 'lc-' + s3s.id &&
      se.claims.video.roomRecord === true &&
      rec?.state === 'recording' &&
      /server_egress/.test(rec.authorization),
    'B10-020 going live with required recording starts the egress by itself and creates a server-side recording',
  );
  const evt = id =>
    JSON.stringify({
      event: 'egress_ended',
      egressInfo: {
        egressId: id,
        status: 'EGRESS_COMPLETE',
        fileResults: [{ filename: ctx.db.t('b10_egress').find(x => x.egressId === id).key }],
      },
    });
  const sign = body =>
    jwt(SEC, {
      iss: KEY,
      exp: Math.floor(Date.now() / 1000) + 60,
      sha256: crypto.createHash('sha256').update(body).digest('base64'),
    });
  const body = evt('EG_TEST1');
  ok(
    verifyWebhook(SEC, sign(body), body) &&
      !verifyWebhook(SEC, sign(body), body + ' ') &&
      !verifyWebhook('other', sign(body), body),
    'B10-020 webhook signature binds the body',
  );
  ok(
    (
      await call(null, 'POST', '/api/v1/b10/media/sfu-webhook', body, {
        rawBody: true,
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + sign(body + 'x') },
      })
    ).s === 401 &&
      (
        await call(null, 'POST', '/api/v1/b10/media/sfu-webhook', body, {
          rawBody: true,
          headers: { 'content-type': 'application/json' },
        })
      ).s === 401,
    'B10-020 a forged or unsigned webhook is refused',
  );
  r = await call(null, 'POST', '/api/v1/b10/media/sfu-webhook', body, {
    rawBody: true,
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + sign(body) },
  });
  const fin = ctx.db.t('recordings').get(rec.id);
  ok(
    r.s === 200 &&
      r.j.complete &&
      fin.state === 'complete' &&
      fin.sha256 === crypto.createHash('sha256').update(mp4buf).digest('hex') &&
      fs.existsSync(fin.file) &&
      fin.file.endsWith('.mp4') &&
      Math.abs(fin.durationMs - 2000) < 400 &&
      (fs.statSync(fin.file).mode & 0o222) === 0,
    'B10-020 completed egress is downloaded, hashed, stored read-only and finalised: ' + JSON.stringify(r.j),
  );
  ok(
    fs
      .readFileSync(ctx.audit.file, 'utf8')
      .split('\n')
      .some(l => l.includes('"recording.finalized"') && l.includes('server_egress')),
    'B10-020 finalisation is in the ledger',
  );
  sfu.close();
  s3.close();
  for (const k of [
    'LC_SFU_KEY',
    'LC_SFU_SECRET',
    'LC_SFU_EGRESS_S3_ENDPOINT',
    'LC_SFU_EGRESS_S3_BUCKET',
    'LC_SFU_EGRESS_S3_REGION',
    'LC_SFU_EGRESS_S3_ACCESS_KEY',
    'LC_SFU_EGRESS_S3_SECRET_KEY',
  ])
    delete process.env[k];
  // ---- B10-021 browser client in real Chromium against a stand-in of the client library
  const vend = path.join(ctx.cfg.frontendDir, 'vendor');
  const lib = path.join(vend, 'livekit-client.esm.mjs');
  const hadVendor = fs.existsSync(vend);
  let chromium;
  try {
    chromium = createRequire(import.meta.url)('playwright').chromium;
  } catch {}
  if (!chromium) {
    ok(false, 'B10-021 Chromium is not available');
    return;
  }
  const cfgOff = (await call(st1.token, 'GET', '/api/v1/b10/media/client-config')).j.result;
  ok(
    cfgOff.vendorPresent === false && /not installed|direct/.test(cfgOff.status),
    'B10-021 without the library file the status says how to install it: ' + cfgOff.status,
  );
  Object.assign(process.env, { LC_SFU_KEY: KEY, LC_SFU_SECRET: SEC });
  const net2 = net.createServer(x => x.destroy()).listen(0);
  await new Promise(o => net2.on('listening', o));
  saveSettings({
    mode: 'sfu',
    sfuUrl: 'https://127.0.0.1:' + net2.address().port,
    iceServers: [],
    turnUrls: [],
    credentialTtlSec: 3600,
  });
  await P('/api/v1/b10/media/effective/check');
  const br = await chromium.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  const lv = mkLive(ctx, { title: 'B10 sfu room', students: ['ST001', 'ST002'] });
  const sid = lv.s.id;
  const mkPage = async () => {
    const lg = await t.login('ST001');
    const cx = await br.newContext({ permissions: ['camera', 'microphone'] });
    await cx.addInitScript(tk => {
      try {
        localStorage.setItem('lc_token', tk);
      } catch {}
    }, lg.token);
    const page = await cx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.goto(t.base + '/');
    return { page, errs, cx };
  };
  // The room code (frontend/js/room/stage.js) calls joinSfu from live/b10-021-sfu-client.js; the test drives that function directly with the same kind of arguments.
  const drive = page =>
    page.evaluate(async sid => {
      const m = await import('/js/live/b10-021-sfu-client.js');
      const { api } = await import('/js/api.js');
      const local = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      const tiles = new Map();
      const notes = [];
      let fell = 0;
      const mk = key => {
        const video = document.createElement('video');
        video.className = 'tile';
        video.dataset.key = key;
        document.body.append(video);
        tiles.set(key, video);
        return { video };
      };
      const sess = await m.joinSfu({
        sid,
        api,
        local,
        tile: mk,
        setStream: (key, ms) => {
          const t = tiles.get(key) || mk(key);
          t.video.srcObject = ms;
          return t;
        },
        names: {},
        uplinkKbps: 5000,
        sendChoice: 'auto',
        recvChoice: () => 'auto',
        screenKey: u => u + ':screen',
        closePeer: u => {
          tiles.get(u)?.remove();
          tiles.delete(u);
        },
        dropTile: k => {
          tiles.get(k)?.remove();
          tiles.delete(k);
        },
        onNote: t => notes.push(t),
        onFallback: () => {
          fell++;
        },
      });
      window.__sess = {
        sess,
        notes,
        get fell() {
          return fell;
        },
      };
      return true;
    }, sid);
  try {
    fs.mkdirSync(vend, { recursive: true });
    fs.writeFileSync(
      lib,
      `export const RoomEvent = { TrackSubscribed: 'ts', TrackUnsubscribed: 'tu', ParticipantDisconnected: 'pd', Reconnecting: 're', Reconnected: 'rc', ConnectionQualityChanged: 'cq', Disconnected: 'dc' }; export class VideoPreset { constructor(w, h, bitrate, fps) { Object.assign(this, { width: w, height: h, encoding: { maxBitrate: bitrate, maxFramerate: fps } }); } } export const Track = { Source: { Microphone: 'microphone', Camera: 'camera', ScreenShare: 'screen_share' } };
export class Room { constructor(o) { this.opts = o; this.l = {}; window.__lk = { room: this, published: [], opts: o }; this.localParticipant = { publishTrack: async (t, o) => { window.__lk.published.push({ kind: t.kind, ...o }); return { track: t }; }, unpublishTrack: async () => {} }; } on(e, f) { this.l[e] = f; return this; } emit(e, ...a) { this.l[e]?.(...a); } async connect(url, token) { window.__lk.url = url; window.__lk.token = token; } async disconnect() { window.__lk.left = true; } }`,
    );
    const A = await mkPage();
    await drive(A.page);
    const lk = await until(() =>
      A.page.evaluate(() =>
        window.__lk && window.__lk.url
          ? {
              url: window.__lk.url,
              token: window.__lk.token,
              pub: window.__lk.published,
              opts: window.__lk.opts,
            }
          : null,
      ),
    );
    const kinds = (lk?.pub || [])
      .map(x => x.kind + (x.simulcast ? '+sim' : ''))
      .sort()
      .join();
    ok(
      lk &&
        /^wss?:/.test(lk.url) &&
        jwtVerify(SEC, lk.token)?.video.room === 'lc-' + sid &&
        /^audio,video(\+sim)?$/.test(kinds) &&
        lk.opts.adaptiveStream === true &&
        lk.opts.dynacast === true &&
        lk.opts.publishDefaults.simulcast === true,
      'B10-021 the room joined the media server with a signed token, published mic and camera, adaptive stream and dynacast on: ' +
        kinds,
    );
    await A.page.evaluate(() => {
      const fake = {
        kind: 'video',
        source: 'camera',
        mediaStreamTrack: document.createElement('canvas').captureStream().getVideoTracks()[0],
      };
      window.__lk.room.emit('ts', fake, {}, { identity: 'remote-user-1', isLocal: false });
    });
    ok(
      await until(() =>
        A.page.evaluate(() => document.querySelectorAll('.tile[data-key="remote-user-1"]').length === 1),
      ),
      'B10-021 a remote track from the media server appears in a tile',
    );
    const tiles0 = await A.page.evaluate(() => document.querySelectorAll('.tile').length);
    await A.page.evaluate(() => window.__lk.room.emit('pd', { identity: 'remote-user-1' }));
    ok(
      await until(() => A.page.evaluate(() => !document.querySelector('.tile[data-key="remote-user-1"]'))),
      'B10-021 a participant who leaves loses their tile',
    );
    await A.page.evaluate(() => window.__lk.room.emit('dc'));
    ok(
      await until(() => A.page.evaluate(() => window.__sess.fell === 1)),
      'B10-021 losing the media server calls the fallback to direct connections',
    );
    ok(A.errs.length === 0, 'B10-021 no page errors: ' + A.errs.join('|'));
    fs.rmSync(lib);
    const B = await mkPage();
    const miss = await B.page.evaluate(async sid => {
      try {
        await (async () => {
          const m = await import('/js/live/b10-021-sfu-client.js');
          const { api } = await import('/js/api.js');
          await m.joinSfu({
            sid,
            api,
            local: null,
            tile: () => ({ video: document.createElement('video') }),
            screenKey: u => u,
            closePeer() {},
          });
        })();
        return 'joined';
      } catch (e) {
        return e.message;
      }
    }, sid);
    ok(
      miss === 'sfu_client_library_missing' && B.errs.length === 0,
      'B10-021 without the library file joinSfu refuses cleanly so the room stays on direct connections: ' +
        miss,
    );
  } finally {
    await br.close();
    fs.rmSync(lib, { force: true });
    if (!hadVendor) fs.rmSync(vend, { recursive: true, force: true });
    net2.close();
    for (const k of ['LC_SFU_KEY', 'LC_SFU_SECRET']) delete process.env[k];
    saveSettings({ mode: 'mesh' });
  }
}
