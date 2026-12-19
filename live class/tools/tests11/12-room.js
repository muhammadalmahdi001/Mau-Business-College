// Tests for B11-008..027 (in-room services).
import * as R from '../../frontend/js/shared/room.js';
import { controlsFor } from '../../src/services/b11/512-room/b11-022-trainer-controls.js';
import { STALE_MS } from '../../src/services/b11/512-room/b11-027-share-heartbeat.js';
import { displayOptions } from '../../src/services/b11/512-room/b11-025-share-surface.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { st1, st2, tr, adm, live } = W;
  const sid = live.session.id;
  const S = p => `/api/v1/sessions/${sid}${p}`;
  await call(st1.token, 'POST', S('/join'), { ackRecording: true });
  await call(st2.token, 'POST', S('/join'), { ackRecording: true });
  const u1 = ctx.identity.ensure('ST001'),
    u2 = ctx.identity.ensure('ST002');
  // self mute / camera
  let r = await call(st1.token, 'POST', S('/b11/self-mute'), { muted: false });
  ok(r.s === 200 && r.j.result.muted === false, 'B11-008 a student can unmute when allowed');
  r = await call(tr.token, 'GET', S('/b11/self-mute'));
  ok(
    r.j.result.rows.some(x => x.state === 'unmuted'),
    'B11-008 the trainer sees who is unmuted',
  );
  const m = ctx.media.state(sid);
  const keep = JSON.stringify(m.perms);
  m.perms[u2.id] = { mic: false, cam: false, screen: false };
  r = await call(st2.token, 'POST', S('/b11/self-mute'), { muted: false });
  ok(
    r.s === 403 && r.j.error === 'mic_locked' && r.j.reason === 'locked_by_trainer',
    'B11-008 unmuting is refused with a reason when the trainer locked the microphone',
  );
  r = await call(st2.token, 'POST', S('/b11/self-mute'), { muted: true });
  ok(r.s === 200, 'B11-008 muting is always allowed');
  r = await call(st2.token, 'POST', S('/b11/camera'), { on: true });
  ok(r.s === 403 && r.j.error === 'camera_locked', 'B11-009 camera on is refused when locked');
  delete m.perms[u2.id];
  r = await call(st1.token, 'POST', S('/b11/audio-only'), { on: true, reason: 'weak_network' });
  ok(
    r.s === 200 && r.j.result.savesKbpsPerStream > 0,
    'B11-042 audio-only mode is recorded with a data-saving estimate',
  );
  r = await call(st1.token, 'POST', S('/b11/camera'), { on: true });
  ok(r.s === 409 && r.j.error === 'audio_only_mode', 'B11-009 camera on is refused while in audio-only mode');
  r = await call(tr.token, 'GET', S('/b11/audio-only'));
  ok(
    r.j.result.rows.length === 1 && r.j.result.rows[0].reason === 'weak_network',
    'B11-042 the trainer sees who is audio-only and why',
  );
  await call(st1.token, 'POST', S('/b11/audio-only'), { on: false });
  r = await call(st1.token, 'POST', S('/b11/camera'), { on: true });
  ok(r.s === 200, 'B11-009 camera on works again after leaving audio-only');
  // speaker election
  let st = null,
    seq = [];
  for (let i = 0; i < 40; i++) {
    const out = R.electSpeaker(st, { a: i < 15 ? 0.5 : 0, b: i >= 10 ? 0.8 : 0.01, c: 0.01 }, i * 100);
    st = out.state;
    seq.push(st.current);
  }
  ok(
    seq[5] === 'a' && seq.at(-1) === 'b' && seq.filter((x, i) => i && x !== seq[i - 1]).length <= 2,
    'B11-010 the highlight moves from a to b once, without flicker',
  );
  st = null;
  let flick = 0,
    prev = null;
  for (let i = 0; i < 100; i++) {
    const out = R.electSpeaker(st, { a: 0.5 + 0.02 * (i % 2), b: 0.5 - 0.02 * (i % 2) }, i * 50);
    st = out.state;
    if (prev && st.current !== prev) flick++;
    prev = st.current;
  }
  ok(flick === 0, 'B11-010 two equally loud people do not make the highlight flicker');
  st = R.electSpeaker(null, { a: 0.6 }, 0).state;
  for (let i = 1; i <= 40; i++) st = R.electSpeaker(st, { a: 0 }, i * 100).state;
  ok(st.current === null, 'B11-010 nobody is highlighted after silence');
  r = await call(st1.token, 'POST', S('/b11/speaker/level'), { level: 0.7 });
  ok(r.j.result.current === u1.id, 'B11-010 the server election names the speaker from reported levels');
  r = await call(st2.token, 'GET', S('/b11/speaker'));
  ok(r.j.result.name && r.j.result.current === u1.id, 'B11-010 everyone can read the current speaker');
  // layouts
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const g = R.galleryLayout(ids, { w: 1000, h: 600 });
  ok(
    g.cells.length === 5 &&
      g.cells.every(c => c.x >= 0 && c.y >= 0 && c.x + c.w <= 1000 && c.y + c.h <= 600) &&
      new Set(g.cells.map(c => c.w)).size === 1,
    'B11-013 gallery tiles are equal and inside the window',
  );
  for (const n of [1, 2, 3, 7, 12, 21]) {
    const x = R.galleryLayout(
      Array.from({ length: n }, (_, i) => 'p' + i),
      { w: 1280, h: 720 },
    );
    const overlap = x.cells.some((a, i) =>
      x.cells.some(
        (b, j) => i < j && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h,
      ),
    );
    ok(!overlap && x.cells.length === n, `B11-013 gallery of ${n} has no overlapping tiles`);
  }
  const sp = R.speakerLayout(ids, { w: 1280, h: 720, active: 'c', featured: 'b' });
  ok(
    sp.main === 'b' && sp.cells.find(c => c.role === 'main').id === 'b' && sp.cells.length === 5,
    'B11-012 the featured speaker beats the active speaker',
  );
  ok(
    R.speakerLayout(ids, { w: 1280, h: 720, pinned: 'e', featured: 'b', active: 'c' }).main === 'e',
    'B11-012 a pin beats everything',
  );
  const wide = R.speakerLayout(ids, { w: 1280, h: 720 }),
    tall = R.speakerLayout(ids, { w: 390, h: 800 });
  ok(
    wide.cells.filter(c => c.role === 'strip').every(c => c.x > 900) &&
      tall.cells.filter(c => c.role === 'strip').every(c => c.y > 600),
    'B11-012 the strip goes right on wide screens and along the bottom on phones',
  );
  ok(
    R.speakerLayout(
      Array.from({ length: 12 }, (_, i) => 'p' + i),
      { stripMax: 4 },
    ).hidden === 7,
    'B11-012 people beyond the strip size are counted as hidden',
  );
  const tl = R.tilesLayout(ids, { w: 700, minW: 200 });
  ok(
    tl.cols === 3 && tl.cells[3].y > 0 && tl.scrollHeight > 0,
    'B11-011 tiles wrap at the minimum width and the page can scroll',
  );
  r = await call(st1.token, 'PUT', '/api/v1/b11/layout/tiles/pref', { minW: 160 });
  r = await call(st1.token, 'GET', S('/b11/layout/tiles?w=700'));
  ok(
    r.s === 200 && r.j.result.cols === 4,
    'B11-011 the server lays out the room with the person’s remembered tile size',
  );
  r = await call(st1.token, 'GET', S('/b11/layout/gallery?w=1000&h=600'));
  ok(r.j.result.cells.length >= 3, 'B11-013 the server lays out the gallery for the people in the room');
  await call(st1.token, 'PUT', '/api/v1/b11/layout/gallery/pref', { aspect: '1x1', gap: 0 });
  r = await call(st1.token, 'GET', S('/b11/layout/gallery?w=1000&h=600'));
  ok(r.j.result.cells[0].w === r.j.result.cells[0].h, 'B11-013 the square aspect option is applied');
  r = await call(st1.token, 'PUT', '/api/v1/b11/layout/speaker/pref', { stripMax: 1 });
  r = await call(st1.token, 'GET', S('/b11/layout/speaker?w=1280&h=720'));
  ok(
    r.j.result.cells.filter(c => c.role === 'strip').length === 1,
    'B11-012 the server applies the strip size',
  );
  // pin
  r = await call(st1.token, 'PUT', S('/b11/pin'), { userId: u2.id });
  ok(r.s === 200, 'B11-014 a person can pin another');
  r = await call(st1.token, 'GET', S('/b11/pin'));
  ok(r.j.result.pinned === u2.id && r.j.result.source === 'self', 'B11-014 the pin is remembered');
  r = await call(st1.token, 'PUT', S('/b11/pin'), { userId: 'nobody' });
  ok(r.s === 404, 'B11-014 pinning someone who is not in the room is refused');
  r = await call(st1.token, 'GET', S('/b11/layout/speaker?w=1280&h=720'));
  ok(r.j.result.main === u2.id, 'B11-014 the speaker layout follows the pin');
  r = await call(st1.token, 'PUT', S('/b11/pin/forced'), { userId: u1.id });
  ok(r.s === 403, 'B11-014 a student cannot force a pin for everyone');
  r = await call(tr.token, 'PUT', S('/b11/pin/forced'), { userId: u1.id });
  ok(r.s === 200, 'B11-014 staff can force a pin');
  r = await call(st2.token, 'GET', S('/b11/pin'));
  ok(
    r.j.result.pinned === u1.id && r.j.result.source === 'staff',
    'B11-014 the staff pin wins over personal pins',
  );
  await call(tr.token, 'PUT', S('/b11/pin/forced'), {});
  ok(R.resolvePin('x', ['a', 'b']) === null, 'B11-014 a pin on someone who left is dropped');
  // quality, disconnect, reconnect, ice
  ok(
    R.qualityScore({ rttMs: 30, lossPct: 0, jitterMs: 3 }).tier === 'good' &&
      R.qualityScore({ rttMs: 600, lossPct: 8, jitterMs: 30 }).tier === 'poor' &&
      R.qualityScore({ rttMs: 900, lossPct: 20, jitterMs: 100 }).tier === 'bad',
    'B11-015 quality tiers from delay, loss and jitter',
  );
  r = await call(st1.token, 'POST', S('/b11/quality'), { rttMs: 800, lossPct: 18, jitterMs: 90, kbps: 20 });
  ok(r.j.result.bars === 1, 'B11-015 a poor connection gets one bar');
  r = await call(tr.token, 'GET', S('/b11/quality'));
  ok(r.j.result.weak === 1 && r.j.result.rows[0].name, 'B11-015 the trainer sees who has a weak connection');
  r = await call(st1.token, 'POST', S('/b11/quality'), { rttMs: -5, lossPct: 0 });
  ok(r.s === 400, 'B11-015 impossible measurements are refused');
  ok(
    [0, 3500, 10000, 40000, 100000].map(x => R.disconnectStage(x).stage).join() ===
      'none,blip,warning,urgent,seat_at_risk' &&
      /seconds/.test(R.disconnectStage(40000, { seatRiskMs: 90000 }).message),
    'B11-016 the stages follow the offline time',
  );
  r = await call(st1.token, 'GET', S('/b11/disconnect-policy'));
  ok(
    r.j.result.seatRiskMs > 0 && r.j.result.grace === 3000,
    'B11-016 the page can download the thresholds while online',
  );
  const mem = ctx.seats.memberAny(sid, u1.id);
  ctx.db.t('memberships').update(mem.id, { state: 'disconnected', disconnectedAt: Date.now() - 12000 });
  r = await call(st1.token, 'GET', S('/b11/connection-stage'));
  ok(
    r.j.result.stage === 'warning' && r.j.result.offlineMs >= 12000,
    'B11-016 the server measures how long the person has been offline',
  );
  ctx.db.t('memberships').update(mem.id, { state: 'active', disconnectedAt: null });
  const rng = () => 0.5;
  ok(
    R.backoffDelay(0, { base: 500, cap: 15000, jitter: 'none' }) === 500 &&
      R.backoffDelay(10, { base: 500, cap: 15000, jitter: 'none' }) === 15000 &&
      R.backoffDelay(2, { jitter: 'full' }, rng) === 1000,
    'B11-017 backoff doubles, is capped and jittered',
  );
  r = await call(st1.token, 'POST', S('/b11/reconnect-plan'), {
    attempt: 1,
    offlineMs: 5000,
    signalling: 'down',
    peers: [
      { id: 'p1', state: 'failed' },
      { id: 'p2', state: 'connected' },
    ],
  });
  ok(
    r.j.result.steps[0] === 'reopen_event_stream' &&
      r.j.result.steps[1] === 'rebuild_peers:p1' &&
      !r.j.result.giveUp,
    'B11-017 the plan reopens the stream first and rebuilds only failed peers',
  );
  r = await call(st1.token, 'POST', S('/b11/reconnect-plan'), {
    attempt: 20,
    offlineMs: 5000,
    signalling: 'up',
  });
  ok(r.j.result.giveUp, 'B11-017 the plan gives up after too many tries');
  r = await call(st1.token, 'POST', S('/b11/reconnect-plan'), {
    attempt: 0,
    offlineMs: 0,
    signalling: 'down',
    online: false,
  });
  ok(
    r.j.result.wait && r.j.result.reason === 'browser_offline',
    'B11-017 while the browser is offline the plan waits for the online event',
  );
  await call(st1.token, 'POST', S('/b11/reconnect-done'), { offlineMs: 8000, attempts: 2 });
  await call(st2.token, 'POST', S('/b11/reconnect-done'), { offlineMs: 20000, attempts: 3 });
  r = await call(tr.token, 'GET', S('/b11/reconnect-stats'));
  ok(
    r.j.result.recoveries === 2 && r.j.result.medianMs === 14000 && r.j.result.worstMs === 20000,
    'B11-017 recovery times are recorded for the trainer',
  );
  r = await call(st1.token, 'POST', S('/b11/ice-restart'), { iceState: 'connected', networkChanged: true });
  ok(
    r.j.result.restart === true && r.j.result.reason === 'network_changed',
    'B11-018 a network change restarts ICE',
  );
  r = await call(st1.token, 'POST', S('/b11/ice-restart'), { iceState: 'failed' });
  ok(
    r.j.result.restart === false && r.j.result.reason === 'too_soon',
    'B11-018 a second restart within 10 seconds is refused by the server',
  );
  ok(
    R.iceRestartDecision({ iceState: 'disconnected', now: 1e6 }).waitMs === 4000 &&
      R.iceRestartDecision({
        iceState: 'failed',
        now: 1e6,
        restarts: [1e6 - 11000, 1e6 - 20000, 1e6 - 30000, 1e6 - 40000, 1e6 - 50000],
      }).reason === 'rate_limited',
    'B11-018 disconnected waits for self-recovery; five in a minute is the limit',
  );
  r = await call(tr.token, 'GET', S('/b11/ice-restarts'));
  ok(r.j.result.total === 1, 'B11-018 restarts are counted for the trainer');
  // controls and panels
  const c1 = controlsFor({
    status: 'live',
    relation: 'lead',
    waiting: 2,
    recording: true,
    recordingPolicy: 'required',
  });
  const by = id => c1.flatMap(g => g.controls).find(c => c.id === id);
  ok(
    by('pause').enabled &&
      !by('start').enabled &&
      by('admit').enabled &&
      !by('rec_stop').enabled &&
      /requires a recording/.test(by('rec_stop').reason),
    'B11-022 controls follow the state: live, 2 waiting, recording required',
  );
  ok(
    !controlsFor({ status: 'live', relation: 'co' })
      .flatMap(g => g.controls)
      .find(c => c.id === 'end').enabled,
    'B11-022 a co-trainer cannot end the class',
  );
  r = await call(tr.token, 'GET', S('/b11/controls'));
  ok(
    r.s === 200 &&
      r.j.result.groups.length === 4 &&
      r.j.result.groups[0].controls[0].path.startsWith('/api/v1/sessions/'),
    'B11-022 the server returns grouped controls with full paths',
  );
  r = await call(st1.token, 'GET', S('/b11/controls'));
  ok(r.s === 403, 'B11-022 students cannot read the trainer panel');
  r = await call(st1.token, 'GET', S('/b11/student-panel'));
  ok(
    r.s === 200 && r.j.result.can.speak === true && Array.isArray(r.j.result.waiting.polls),
    'B11-023 the student panel reports abilities and waiting items',
  );
  // share
  ok(
    displayOptions(['window', 'browser']).video.displaySurface === 'browser' &&
      displayOptions(['window']).monitorTypeSurfaces === 'exclude',
    'B11-025 the browser is asked for the tab picker first and whole-screen is excluded when not allowed',
  );
  r = await call(tr.token, 'PUT', S('/b11/share/policy'), { allowed: ['window', 'browser'] });
  ok(r.s === 200, 'B11-025 the trainer sets the allowed surfaces');
  r = await call(st1.token, 'POST', S('/b11/share/surface'), { displaySurface: 'monitor' });
  ok(
    r.j.result.allowed === false && /not allowed/.test(r.j.result.message),
    'B11-025 a whole-screen share is refused by policy',
  );
  r = await call(st1.token, 'POST', S('/b11/share/surface'), { displaySurface: 'browser' });
  ok(r.j.result.allowed, 'B11-025 a tab share is allowed');
  r = await call(tr.token, 'PUT', S('/b11/share/policy'), { allowed: ['nothing'] });
  ok(r.s === 400, 'B11-025 a policy with no valid surface is refused');
  const shareState = ctx.sstate(sid, 'screenshare', { by: null, since: null });
  shareState.by = u1.id;
  shareState.since = Date.now();
  r = await call(st1.token, 'POST', S('/b11/share/outcome'), { outcome: 'cancelled' });
  ok(
    r.j.result.released === true && ctx.sstate(sid, 'screenshare', {}).by === null,
    'B11-026 a cancelled prompt releases the share slot',
  );
  ctx.sstate(sid, 'screenshare', {}).by = u1.id;
  r = await call(st1.token, 'POST', S('/b11/share/outcome'), { outcome: 'granted' });
  ok(
    r.j.result.released === false && ctx.sstate(sid, 'screenshare', {}).by === u1.id,
    'B11-026 a granted prompt keeps the share',
  );
  ctx.sstate(sid, 'screenshare', {}).by = null;
  r = await call(tr.token, 'GET', S('/b11/share/outcomes'));
  ok(r.j.result.rows.length === 2, 'B11-026 outcomes are listed for the trainer');
  ctx.sstate(sid, 'screenshare', {}).by = u1.id;
  await call(st1.token, 'POST', S('/b11/share/heartbeat'), {});
  r = await call(st2.token, 'GET', S('/b11/share/state'));
  ok(
    r.j.result.active && r.j.result.lastBeatMs < 2000,
    'B11-027 a heartbeat keeps the sharing indicator alive',
  );
  ctx.b11.shareBeats.get(sid).t = Date.now() - STALE_MS - 1000;
  ctx.b11.shareSweep();
  r = await call(st2.token, 'GET', S('/b11/share/state'));
  ok(!r.j.result.active, 'B11-027 a share whose heartbeat stopped is cleared for everyone');
  r = await call(st1.token, 'POST', S('/b11/share/heartbeat'), {});
  ok(r.j.result.sharing === false, 'B11-027 a heartbeat from a non-sharer changes nothing');
  void keep;
}
