import net from 'node:net';
import { makeLive } from '../lib/seed.js';
export default async function (T, W) {
  const { ctx, call, ok } = T;
  const { tr, st1, st2, adm, U } = W;
  const names = Array.from({ length: 8 }, (_, i) => 'ST' + String(i + 1).padStart(3, '0'));
  const live = makeLive(ctx, names);
  const sid = live.session.id;
  const al = k =>
    ctx.db
      .t('b3_alerts')
      .all()
      .filter(a => a.kind === k);
  // 124 mass disconnect
  for (const e of names.slice(0, 4))
    ctx.db.t('mevents').insert({
      sessionId: sid,
      userId: U(e).id,
      type: 'disconnected',
      ts: Date.now() - 5000,
      actor: U(e).id,
    });
  await ctx.kit.automations.get('mass-disconnect-guard').run(true);
  ok(
    al('media.mass_disconnect').length === 1 && /4 of 9/.test(al('media.mass_disconnect')[0].text),
    'mass disconnect alert: ' + al('media.mass_disconnect')[0]?.text,
  );
  // 125/130 devices
  const ua = {
    headers: {
      'user-agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36',
    },
  };
  let r = await call(
    st1.token,
    'POST',
    `/api/v1/sessions/${sid}/b3/device-report`,
    { cameras: 1, mics: 1, camPerm: 'granted', micPerm: 'granted' },
    ua,
  );
  ok(r.s === 200, 'device report');
  r = await call(st2.token, 'POST', `/api/v1/sessions/${sid}/b3/device-report`, {
    cameras: 0,
    mics: 1,
    camPerm: 'denied',
    micPerm: 'granted',
    gumError: 'NotAllowedError',
  });
  ok(r.s === 200, 'device report 2');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b3/device-report`, {
    cameras: 1,
    mics: 1,
    camPerm: 'granted',
    micPerm: 'granted',
  });
  ok(r.j.ignored, 'staff not counted');
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b3/devices`);
  ok(
    r.j.reports === 2 &&
      r.j.groups.some(g => g.dimension === 'OS' && g.value === 'Android' && g.count === 1) &&
      r.j.groups.some(g => g.dimension === 'Device' && g.value === 'mobile'),
    'census groups',
  );
  r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b3/devices`);
  ok(r.s === 403, 'student denied census');
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b3/permission-failures`);
  ok(
    r.j.reasons.some(x => x.reason === 'NotAllowedError' && x.students === 1) &&
      r.j.reasons.some(x => x.reason === 'denied') &&
      r.j.reasons.some(x => x.reason === 'none'),
    'failure reasons: ' + r.j.reasons.map(x => x.reason),
  );
  // quality fixtures: 8 students, ST008 poor, ST001-004 poor in the same minute (class-wide)
  const t0 = Date.now() - 600000;
  names.forEach((e, i) => {
    for (let k = 0; k < 4; k++)
      ctx.db.t('quality').insert({
        sessionId: sid,
        userId: U(e).id,
        rttMs: i === 7 ? 700 : 80 + i * 10,
        lossPct: i === 7 ? 12 : 0.5,
        kbps: i === 7 ? 90 : 800 + i * 50,
        tier: i === 7 || (k === 0 && i < 5) ? 'poor' : 'good',
        ts: k === 0 ? t0 : t0 + (k + 1) * 120000 + i * 1000,
      });
  });
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b3/mesh-load?videoKbps=250`);
  ok(
    r.j.connectionsPerBrowser === 8 &&
      r.j.peerConnectionsTotal === 36 &&
      r.j.uploadWithVideoKbps === 8 * (32 + 250) &&
      r.j.uploadAudioOnlyKbps === 256,
    'mesh arithmetic: ' +
      JSON.stringify([r.j.connectionsPerBrowser, r.j.peerConnectionsTotal, r.j.uploadWithVideoKbps]),
  );
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b3/quality-score`);
  ok(r.j.score > 0 && r.j.score < 100 && r.j.samples === 32, 'quality score ' + r.j.score);
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b3/network-blame`);
  ok(
    r.j.classWideWindows >= 1 && r.j.students.find(s => s.name === 'Student 8' && s.poorOwn >= 3),
    'network blame: personal problem for ST008, class-wide window found',
  );
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b3/bandwidth-advice`);
  ok(
    r.j.advice.find(a => a.name === 'Student 8').recommend === 'audio-only' &&
      r.j.askAudioOnly.includes('Student 8') &&
      r.j.advice.find(a => a.name === 'Student 1').recommend === 'good video',
    'per-student advice',
  );
  r = await call(
    U('ST008') && (await T.login('ST008')).token,
    'GET',
    `/api/v1/sessions/${sid}/b3/bandwidth-advice`,
  );
  ok(r.j.advice.length === 1 && r.j.askAudioOnly === undefined, 'student sees only own advice');
  // 127 directive
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b3/media-directive`, { preset: 'save-data' });
  ok(r.s === 403, 'student cannot apply preset');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b3/media-directive`, { preset: 'save-data' });
  ok(r.s === 200 && r.j.camPolicy === 'off', 'preset applied');
  ok(
    ctx.media.state(sid).camPolicy === 'off' && ctx.media.state(sid).micPolicy === 'hand_only',
    'media state changed',
  );
  r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/media/permissions`);
  ok(r.j.me.cam === false, 'student camera now off');
  await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b3/media-directive`, { preset: 'discussion' });
  ok(ctx.media.state(sid).camPolicy === 'free', 'discussion restores');
  // 132 turn
  delete process.env.LC_TURN_URL;
  r = await call(adm.token, 'GET', '/api/v1/b3/media/turn-readiness');
  ok(r.j.turnConfigured === false && r.j.stunOnly && /TURN/.test(r.j.verdict), 'no TURN reported');
  const srv = net.createServer(s => s.end());
  await new Promise(x => srv.listen(0, '127.0.0.1', x));
  process.env.LC_TURN_URL = `turn:127.0.0.1:${srv.address().port}`;
  r = await call(adm.token, 'GET', '/api/v1/b3/media/turn-readiness');
  ok(r.j.turnConfigured && r.j.tcpReach === 'reachable', 'TURN reachable');
  srv.close();
  r = await call(adm.token, 'GET', '/api/v1/b3/media/turn-readiness');
  ok(/^error|timeout/.test(r.j.tcpReach), 'TURN down detected: ' + r.j.tcpReach);
  delete process.env.LC_TURN_URL;
  r = await call(tr.token, 'GET', '/api/v1/b3/media/turn-readiness');
  ok(r.s === 403, 'trainer denied TURN page');
  // 133 clock
  r = await call(st1.token, 'GET', '/api/v1/b3/clock');
  ok(Math.abs(r.j.serverTs - Date.now()) < 2000, 'server time endpoint');
  r = await call(st1.token, 'POST', '/api/v1/b3/clock', { offsetMs: 125000, rttMs: 40 });
  ok(r.j.skewSec === 125, 'skew recorded');
  ok(
    ctx.db.t('notifications').find(n => n.type === 'clock.skew' && n.userId === U('ST001').id),
    'skew notice sent',
  );
  r = await call(st2.token, 'POST', '/api/v1/b3/clock', { offsetMs: 90000, rttMs: 9000 });
  ok(r.j.ignored, 'high-RTT measurement ignored');
  r = await call(tr.token, 'GET', '/api/v1/b3/clock/skewed');
  ok(r.j.users.length === 1 && r.j.users[0].skewSec === 125, 'skewed list');
}
