// Tests for B11-001..007 (devices) and the shared logic they use.
import * as D from '../../frontend/js/shared/devices.js';
export default async function (t, W) {
  const { call, ok } = t;
  const { st1, tr, adm, live } = W;
  const sid = live.session.id;
  const devs = [
    { kind: 'audioinput', deviceId: 'default', label: 'Default - Headset', groupId: 'g1' },
    { kind: 'audioinput', deviceId: 'mic-a', label: 'USB Mic', groupId: 'g2' },
    { kind: 'audioinput', deviceId: 'mic-b', label: 'Laptop Mic', groupId: 'g3' },
    { kind: 'videoinput', deviceId: 'cam-a', label: 'Front Camera', groupId: 'g4' },
    { kind: 'videoinput', deviceId: 'cam-b', label: 'OBS Virtual Camera', groupId: 'g5' },
    { kind: 'audiooutput', deviceId: 'spk-a', label: 'Speakers', groupId: 'g6' },
  ];
  const inv = D.inventory(devs);
  ok(
    inv.microphone.length === 3 && inv.camera.length === 2 && inv.speaker.length === 1 && !inv.labelsHidden,
    'B11-001 inventory sorts devices into microphone, camera, speaker',
  );
  ok(
    D.inventory(devs.map(d => ({ ...d, label: '' }))).labelsHidden &&
      D.inventory(devs.map(d => ({ ...d, label: '' }))).microphone[1].label === 'Microphone 1',
    'B11-001 unlabeled devices get stable placeholder names and the page is told labels are hidden',
  );
  // microphone
  let r = await call(st1.token, 'PUT', '/api/v1/b11/devices/microphone', { id: 'mic-a', label: 'USB Mic' });
  ok(r.s === 200, 'B11-001 saving the microphone choice works');
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/microphone/resolve', { devices: devs });
  ok(
    r.j.result.deviceId === 'mic-a' &&
      r.j.result.reason === 'exact' &&
      r.j.result.constraints.deviceId.exact === 'mic-a',
    'B11-001 the saved microphone is opened by id',
  );
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/microphone/resolve', {
    devices: devs.map(d => (d.deviceId === 'mic-a' ? { ...d, deviceId: 'mic-a-new' } : d)),
  });
  ok(
    r.j.result.deviceId === 'mic-a-new' && r.j.result.reason === 'label',
    'B11-001 when the id changed the label finds the same microphone',
  );
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/microphone/resolve', {
    devices: devs.filter(d => d.deviceId !== 'mic-a'),
  });
  ok(
    r.j.result.deviceId === 'default' && /not available/.test(r.j.result.notice),
    'B11-001 an unplugged microphone falls back to the default with a notice',
  );
  ok(
    D.deviceChange(inv.microphone, inv.microphone.slice(1), 'default').activeLost,
    'B11-001 device change detects that the active device vanished',
  );
  // camera
  await call(st1.token, 'PUT', '/api/v1/b11/devices/camera', {
    id: 'cam-b',
    label: 'OBS Virtual Camera',
    tier: 'high',
  });
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/camera/resolve', { devices: devs });
  ok(
    r.j.result.deviceId === 'cam-b' && r.j.result.constraints.width.ideal === 1280,
    'B11-002 the saved camera and quality tier are applied',
  );
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/camera/resolve', {
    devices: devs.filter(d => d.deviceId !== 'cam-b'),
  });
  ok(r.j.result.deviceId === 'cam-a', 'B11-002 a missing camera falls back to the first real camera');
  // permissions
  r = await call(st1.token, 'POST', '/api/v1/b11/permissions/report', {
    camera: 'denied',
    microphone: 'granted',
    sid,
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko/20100101 Firefox/120.0',
  });
  ok(
    r.s === 200 &&
      r.j.result.camera.severity === 'error' &&
      /permissions icon/.test(r.j.result.camera.steps[0]) &&
      r.j.result.microphone.severity === 'ok',
    'B11-003 a blocked camera gets Firefox-specific steps and the microphone is fine',
  );
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b11/permission-summary`);
  ok(r.j.result.cameraBlocked.length === 1, 'B11-003 the trainer sees who has a blocked camera');
  ok(
    D.permissionAdvice(
      'denied',
      'microphone',
      D.classifyBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17.0 Mobile Safari/604.1',
      ),
    ).steps[0].includes('Settings'),
    'B11-003 phones are told to use the phone settings',
  );
  // pre-join
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b11/prejoin-test`, {
    mic: { ok: true, code: 'good' },
    camera: { ok: false, code: 'black', message: 'black' },
    speaker: { heard: true },
    network: { tier: 'poor' },
    caps: { secure: true, getUserMedia: true, RTCPeerConnection: true },
  });
  ok(
    r.j.result.ready &&
      r.j.result.recommendAudioOnly &&
      r.j.result.warnings.some(w => w.code === 'camera_black'),
    'B11-004 verdict: ready, with audio-only recommended when camera and network are poor',
  );
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b11/prejoin-test`, {
    mic: { ok: false, code: 'silent', message: 'silent' },
  });
  ok(
    !r.j.result.ready && r.j.result.issues[0].code === 'mic_silent',
    'B11-004 a silent microphone makes the person not ready',
  );
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b11/prejoin-status`);
  ok(
    r.s === 200 && r.j.result.rows.some(x => x.name && x.tested === true && x.ready === false),
    'B11-004 the trainer sees who is not ready',
  );
  // camera judging
  const flat = v => Array.from({ length: 144 }, () => v),
    noisy = () => Array.from({ length: 144 }, (_, i) => ((i * 37) % 200) + 20);
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/camera/judge', { frames: [flat(2)] });
  ok(r.j.result.code === 'black' && !r.j.result.ok, 'B11-005 a black frame is reported');
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/camera/judge', { frames: [noisy(), noisy()] });
  ok(r.j.result.code === 'frozen', 'B11-005 two identical frames are reported as frozen');
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/camera/judge', {
    frames: [noisy(), noisy().map((v, i) => (v + i) % 240)],
  });
  ok(r.j.result.ok && r.j.result.code === 'good', 'B11-005 a changing, well-lit picture is good');
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/camera/judge', { frames: [['x']] });
  ok(r.s === 400, 'B11-005 a malformed frame sample is refused');
  // microphone level
  const sine = (amp, n = 2048) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin(i / 5));
  const rd = x => {
    const s = D.levelStats(x);
    return { n: s.n, rms: s.rms, peak: s.peak, dbfs: s.dbfs, clipping: s.clipping, silent: s.silent };
  };
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/microphone/judge', {
    readings: [rd(sine(0.3)), rd(sine(0.2))],
  });
  ok(r.j.result.ok && r.j.result.code === 'good', 'B11-006 a normal voice level is good');
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/microphone/judge', {
    readings: [rd(new Float32Array(2048))],
  });
  ok(r.j.result.code === 'silent', 'B11-006 digital silence is reported');
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/microphone/judge', { readings: [rd(sine(1.0))] });
  ok(r.j.result.code === 'clipping', 'B11-006 clipping is reported');
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/microphone/judge', { readings: [rd(sine(0.004))] });
  ok(r.j.result.code === 'too_quiet', 'B11-006 a very quiet microphone is reported');
  // speaker tone
  const tone = D.renderTone({ hz: 500, ms: 1000 }, 48000);
  let z = 0;
  for (let i = 1; i < tone.length; i++) if (tone[i - 1] < 0 && tone[i] >= 0) z++;
  ok(
    z === 500 && Math.abs(tone[0]) < 1e-3 && Math.max(...tone) <= 0.2001,
    'B11-007 the test tone is 500 Hz, fades in and stays within the safe gain',
  );
  await call(st1.token, 'PUT', '/api/v1/b11/devices/speaker', { id: 'spk-a', label: 'Speakers' });
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/speaker/resolve', { devices: devs });
  ok(r.j.result.deviceId === 'spk-a', 'B11-007 the saved speaker is chosen');
  r = await call(st1.token, 'POST', '/api/v1/b11/devices/speaker/resolve', {
    devices: devs,
    canSetSink: false,
  });
  ok(
    r.j.result.reason === 'browser_uses_system_output',
    'B11-007 browsers that cannot switch output are told so',
  );
  // audio constraints + listen-only + fallback
  const sup = { echoCancellation: true, noiseSuppression: true, autoGainControl: false, deviceId: true };
  r = await call(st1.token, 'POST', '/api/v1/b11/audio/negotiate', { supported: sup });
  ok(
    r.j.result.dropped.includes('autoGainControl') && r.j.result.constraints.echoCancellation === true,
    'B11-019 constraints the browser does not support are dropped before the request',
  );
  await call(st1.token, 'PUT', '/api/v1/b11/audio/constraints', {
    echoCancellation: false,
    noiseSuppression: true,
    autoGainControl: true,
  });
  r = await call(st1.token, 'GET', '/api/v1/b11/audio/constraints');
  ok(
    r.j.result.constraints.echoCancellation === false,
    'B11-019 each switch is stored per person (echo cancellation off for music)',
  );
  r = await call(
    st1.token,
    'POST',
    '/api/v1/b11/audio/applied-check',
    {
      settings: { echoCancellation: true, noiseSuppression: true },
      wanted: { echoCancellation: false, noiseSuppression: true, autoGainControl: true },
    },
    { headers: { 'user-agent': 'Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36' } },
  );
  ok(
    r.j.result.rows.find(x => x.key === 'echoCancellation').ok === false &&
      r.j.result.rows.find(x => x.key === 'autoGainControl').ok === null,
    'B11-019 a setting the browser reports differently is flagged; an unreported one is unknown',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/audio/applied-summary');
  ok(
    r.j.result.rows.some(x => x.key === 'echoCancellation' && x.ignored === 1),
    'B11-019 the administrator sees which browsers ignore which setting',
  );
  ok(
    D.listenOnlyDecision({ micDenied: true }).mode === 'camera_only' &&
      D.listenOnlyDecision({ micDenied: true, camDenied: true }).mode === 'listen_only' &&
      D.listenOnlyDecision({}).mode === 'full',
    'B11-020 mode decisions for denied permissions',
  );
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b11/listen-only`, {
    micDenied: true,
    camDenied: true,
  });
  ok(r.j.result.mode === 'listen_only', 'B11-020 listen-only is recorded');
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b11/listen-only`);
  ok(r.j.result.rows.length === 1, 'B11-020 the trainer sees who can only listen');
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b11/listen-only`, {});
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b11/listen-only`);
  ok(r.j.result.rows.length === 0, 'B11-020 the record clears when the problem is gone');
  r = await call(
    st1.token,
    'POST',
    '/api/v1/b11/media-fallback',
    { caps: { secure: false, getUserMedia: false, RTCPeerConnection: true } },
    { headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 13) Chrome/120.0.0.0 Mobile Safari/537.36' } },
  );
  ok(
    r.j.result.level === 'listen_only' &&
      r.j.result.hide.includes('microphone') &&
      /secure/.test(r.j.result.message),
    'B11-021 an insecure page gets listen-only, the message and the controls to hide',
  );
  r = await call(st1.token, 'POST', '/api/v1/b11/media-fallback', {
    caps: { secure: true, getUserMedia: true, RTCPeerConnection: false },
  });
  ok(r.j.result.level === 'none', 'B11-021 a browser with no WebRTC cannot join');
  r = await call(adm.token, 'GET', '/api/v1/b11/media-fallback/seen');
  ok(r.j.result.rows.length >= 1, 'B11-021 the administrator sees the unsupported browsers');
}
