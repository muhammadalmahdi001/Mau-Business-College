import { lt } from '../learn/i18n.js';
// Pure device and media logic (batch 11). No DOM access at import time: the same file runs in the browser modules (frontend/js/live/b11-*.js) and inside the server services, so a browser and the server always judge a device the same way.
export const KINDS = { audioinput: 'microphone', videoinput: 'camera', audiooutput: 'speaker' };
const cap = s => s[0].toUpperCase() + s.slice(1);
const VIRTUAL = /^(default|communications)$/i;

// Turns navigator.mediaDevices.enumerateDevices() output into three named lists. Browsers hide labels until permission is granted: unlabeled devices get stable placeholder names and `labelsHidden` tells the page to ask for permission first.
export function inventory(list) {
  const out = { microphone: [], camera: [], speaker: [], labelsHidden: false };
  const src = Array.isArray(list) ? list : [];
  for (const d of src) {
    const k = KINDS[d.kind];
    if (!k) continue;
    out[k].push({
      id: String(d.deviceId || ''),
      label: String(d.label || ''),
      groupId: String(d.groupId || ''),
      virtual: VIRTUAL.test(d.deviceId || ''),
    });
  }
  out.labelsHidden = src.some(d => KINDS[d.kind]) && src.filter(d => KINDS[d.kind]).every(d => !d.label);
  for (const k of ['microphone', 'camera', 'speaker']) {
    let n = 0;
    for (const d of out[k]) {
      if (!d.label) d.label = d.virtual ? 'System default ' + k : cap(k) + ' ' + ++n;
    }
  }
  return out;
}

// Chooses the device to open: the saved id first, then the saved label (ids change when a browser clears site data), then the system default, then the first real device.
export function pickDevice(devices, saved = {}, { avoidVirtual = false } = {}) {
  const list = Array.isArray(devices) ? devices : [];
  if (!list.length) return { device: null, reason: 'none' };
  if (saved.id) {
    const d = list.find(x => x.id === saved.id);
    if (d) return { device: d, reason: 'exact' };
  }
  if (saved.label) {
    const want = String(saved.label).trim().toLowerCase();
    const d = list.find(x => x.label.trim().toLowerCase() === want);
    if (d) return { device: d, reason: 'label' };
  }
  const real = list.filter(x => !x.virtual);
  if (!avoidVirtual) {
    const d = list.find(x => /^default$/i.test(x.id));
    if (d) return { device: d, reason: 'default' };
  }
  return real.length ? { device: real[0], reason: 'first' } : { device: list[0], reason: 'first' };
}

// What the page should do when a saved device has unplugged.
export function deviceChange(prevList, nextList, activeId) {
  const prev = new Set((prevList || []).map(d => d.id)),
    next = new Set((nextList || []).map(d => d.id));
  const added = [...next].filter(i => !prev.has(i)),
    removed = [...prev].filter(i => !next.has(i));
  return {
    added,
    removed,
    activeLost: !!activeId && removed.includes(activeId),
    changed: added.length + removed.length > 0,
  };
}

export function audioConstraints({
  deviceId,
  echoCancellation = true,
  noiseSuppression = true,
  autoGainControl = true,
  channelCount = 1,
  sampleRate,
} = {}) {
  const a = {
    echoCancellation: !!echoCancellation,
    noiseSuppression: !!noiseSuppression,
    autoGainControl: !!autoGainControl,
    channelCount,
  };
  if (sampleRate) a.sampleRate = sampleRate;
  if (deviceId && !VIRTUAL.test(deviceId)) a.deviceId = { exact: deviceId };
  return a;
}
// Removes constraints the browser says it cannot honour (from navigator.mediaDevices.getSupportedConstraints()) so getUserMedia never rejects because of an unknown key.
export function negotiateAudio(supported = {}, wanted = {}) {
  const dropped = [],
    c = { ...wanted };
  for (const k of Object.keys(c)) {
    if (k === 'deviceId') {
      if (supported.deviceId === false) {
        delete c[k];
        dropped.push(k);
      }
      continue;
    }
    if (
      supported[k] === false ||
      (supported[k] === undefined && Object.keys(supported).length && !(k in supported))
    ) {
      delete c[k];
      dropped.push(k);
    }
  }
  return { constraints: c, dropped };
}
// Compares what was asked for with MediaStreamTrack.getSettings(): a browser may accept a constraint and still not apply it (the real answer is in the settings).
export function auditApplied(settings = {}, wanted = {}) {
  const rows = [];
  for (const k of ['echoCancellation', 'noiseSuppression', 'autoGainControl']) {
    if (!(k in wanted)) continue;
    const got = settings[k];
    rows.push({
      key: k,
      wanted: !!wanted[k],
      got: got === undefined ? null : !!got,
      ok: got === undefined ? null : !!got === !!wanted[k],
    });
  }
  return rows;
}
export function videoConstraints({ deviceId, tier = 'med', facingMode } = {}) {
  const T = {
    low: { w: 320, h: 180, fps: 12 },
    med: { w: 640, h: 360, fps: 20 },
    high: { w: 1280, h: 720, fps: 30 },
  }[tier] || { w: 640, h: 360, fps: 20 };
  const v = { width: { ideal: T.w }, height: { ideal: T.h }, frameRate: { ideal: T.fps, max: T.fps } };
  if (deviceId && !VIRTUAL.test(deviceId)) v.deviceId = { exact: deviceId };
  else if (facingMode) v.facingMode = facingMode;
  return v;
}

export function classifyBrowser(ua = '') {
  const m = re => {
    const x = re.exec(ua);
    return x ? Number(x[1].split('.')[0]) : null;
  };
  const os = /Android/i.test(ua)
    ? 'android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'ios'
      : /Windows/i.test(ua)
        ? 'windows'
        : /Mac OS X/i.test(ua)
          ? 'macos'
          : /Linux/i.test(ua)
            ? 'linux'
            : 'unknown';
  let family = 'other',
    version = null;
  if (/Edg\//.test(ua)) {
    family = 'edge';
    version = m(/Edg\/([\d.]+)/);
  } else if (/OPR\/|Opera/.test(ua)) {
    family = 'opera';
    version = m(/OPR\/([\d.]+)/);
  } else if (/Firefox\/|FxiOS\//.test(ua)) {
    family = 'firefox';
    version = m(/(?:Firefox|FxiOS)\/([\d.]+)/);
  } else if (/Chrome\/|CriOS\//.test(ua)) {
    family = 'chrome';
    version = m(/(?:Chrome|CriOS)\/([\d.]+)/);
  } else if (/Safari\//.test(ua) && /Version\//.test(ua)) {
    family = 'safari';
    version = m(/Version\/([\d.]+)/);
  }
  return { family, version, os, mobile: os === 'android' || os === 'ios' || /Mobile/i.test(ua) };
}

// Permission advice: steps differ by browser because each puts the site settings in a different place.
export function permissionAdvice(state, kind, browser = {}) {
  const what = kind === 'camera' ? 'camera' : 'microphone';
  if (state === 'granted')
    return { severity: 'ok', title: lt('Your {a} is allowed', { a: what }), steps: [] };
  if (state === 'prompt')
    return {
      severity: 'info',
      title: lt('The browser will ask for your {a}', { a: what }),
      steps: [
        lt('Choose “Allow” when the browser asks.'),
        lt('Pick “Allow while visiting the site” if you are offered a choice.'),
      ],
    };
  const where =
    browser.family === 'firefox'
      ? 'Click the permissions icon left of the address, then clear the blocked entry for the ' + what + '.'
      : browser.family === 'safari'
        ? 'Open Safari ▸ Settings ▸ Websites ▸ ' + cap(what) + ' and set this site to Ask or Allow.'
        : browser.os === 'ios' || browser.os === 'android'
          ? 'Open the phone Settings ▸ the browser app ▸ ' + cap(what) + ' and turn it on.'
          : 'Click the padlock or settings icon left of the address, open Site settings, and set ' +
            cap(what) +
            ' to Allow.';
  return {
    severity: state === 'denied' ? 'error' : 'warn',
    title: lt('Your {a} is blocked', { a: what }),
    steps: [
      where,
      lt('Reload this page.'),
      lt('You can still join in listen-only mode if you cannot change it.'),
    ],
  };
}

export function mediaSupport(caps = {}) {
  const missing = [];
  if (!caps.secure) missing.push('secure_context');
  if (!caps.getUserMedia) missing.push('getUserMedia');
  if (!caps.RTCPeerConnection) missing.push('RTCPeerConnection');
  if (!caps.getDisplayMedia) missing.push('getDisplayMedia');
  if (!caps.MediaRecorder) missing.push('MediaRecorder');
  if (!caps.setSinkId) missing.push('setSinkId');
  const core = ['secure_context', 'getUserMedia', 'RTCPeerConnection'].filter(x => missing.includes(x));
  const level = core.includes('RTCPeerConnection') ? 'none' : core.length ? 'listen_only' : 'full';
  const msg = {
    none: 'This browser cannot join a live class. Please use a current version of Chrome, Edge, Firefox or Safari.',
    listen_only: caps.secure
      ? 'This browser cannot use the camera or microphone. You can watch, listen and use chat.'
      : 'Open the class through the secure (https) address to use your camera and microphone.',
    full: missing.length
      ? 'Everything needed to join works. Not available here: ' + missing.join(', ') + '.'
      : 'Everything needed works.',
  }[level];
  return {
    level,
    missing,
    message: msg,
    canSpeak: level === 'full',
    canShare: level === 'full' && !missing.includes('getDisplayMedia'),
    canChooseSpeaker: !missing.includes('setSinkId'),
  };
}
export function listenOnlyDecision({ micDenied, camDenied, apiMissing } = {}) {
  if (apiMissing) return { mode: 'listen_only', sendMic: false, sendCamera: false, reason: 'no_media_api' };
  if (micDenied && camDenied)
    return { mode: 'listen_only', sendMic: false, sendCamera: false, reason: 'both_denied' };
  if (micDenied) return { mode: 'camera_only', sendMic: false, sendCamera: true, reason: 'mic_denied' };
  if (camDenied) return { mode: 'audio_only', sendMic: true, sendCamera: false, reason: 'camera_denied' };
  return { mode: 'full', sendMic: true, sendCamera: true, reason: 'ok' };
}

// ---- measurements -------------------------------------------------------------
export function levelStats(samples, { clipAt = 0.99, silentBelowDb = -60 } = {}) {
  const n = samples?.length || 0;
  if (!n) return { n: 0, rms: 0, peak: 0, dbfs: -Infinity, clipping: false, silent: true };
  let s = 0,
    p = 0,
    clips = 0;
  for (let i = 0; i < n; i++) {
    const v = samples[i];
    s += v * v;
    const a = Math.abs(v);
    if (a > p) p = a;
    if (a >= clipAt) clips++;
  }
  const rms = Math.sqrt(s / n),
    dbfs = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
  return { n, rms, peak: p, dbfs, clipping: clips / n > 0.001, silent: dbfs < silentBelowDb };
}
// Verdict from a series of level readings taken while the person speaks (each reading from levelStats).
export function micVerdict(readings) {
  const rs = (readings || []).filter(x => x && x.n);
  if (!rs.length)
    return {
      ok: false,
      code: 'no_data',
      message: lt('No sound was measured. Check that the right microphone is selected.'),
    };
  const loud = Math.max(...rs.map(x => x.dbfs)),
    clip = rs.some(x => x.clipping),
    voiced = rs.filter(x => x.dbfs > -50).length / rs.length;
  if (loud < -60)
    return {
      ok: false,
      code: 'silent',
      message: lt('The microphone is silent. It may be muted or the wrong one is selected.'),
      peakDb: loud,
    };
  if (clip)
    return {
      ok: false,
      code: 'clipping',
      message: lt('The sound is distorted. Move back from the microphone or lower its volume.'),
      peakDb: loud,
    };
  if (loud < -40)
    return {
      ok: false,
      code: 'too_quiet',
      message: lt('The microphone is very quiet. Move closer or raise its volume.'),
      peakDb: loud,
    };
  return {
    ok: true,
    code: 'good',
    message: lt('Your microphone is working well.'),
    peakDb: loud,
    voicedShare: Math.round(voiced * 100) / 100,
  };
}
// Luma grid sampled from a preview frame (values 0..255). A black or frozen frame means a covered, disabled or failing camera.
export function lumaStats(grid) {
  const n = grid?.length || 0;
  if (!n) return { n: 0, mean: 0, stdev: 0 };
  let s = 0;
  for (const v of grid) s += v;
  const mean = s / n;
  let q = 0;
  for (const v of grid) q += (v - mean) ** 2;
  return { n, mean, stdev: Math.sqrt(q / n) };
}
export function cameraVerdict(stats, previous) {
  if (!stats.n) return { ok: false, code: 'no_frame', message: lt('No picture arrived from the camera.') };
  if (stats.mean < 12 && stats.stdev < 6)
    return {
      ok: false,
      code: 'black',
      message: lt('The picture is black. The lens may be covered, or the camera is in use by another app.'),
    };
  if (stats.mean > 245 && stats.stdev < 6)
    return {
      ok: false,
      code: 'white',
      message: lt('The picture is completely white. Point the camera away from direct light.'),
    };
  if (
    previous &&
    previous.n === stats.n &&
    Math.abs(previous.mean - stats.mean) < 0.01 &&
    Math.abs(previous.stdev - stats.stdev) < 0.01
  )
    return {
      ok: false,
      code: 'frozen',
      message: lt('The picture does not change. The camera may be frozen.'),
    };
  if (stats.mean < 45)
    return {
      ok: true,
      code: 'dark',
      message: lt('The camera works but the room is dark. Add light in front of you.'),
    };
  return { ok: true, code: 'good', message: lt('Your camera is working well.') };
}
export function prejoinVerdict(r = {}) {
  const issues = [],
    warn = [];
  if (r.support && r.support.level !== 'full') issues.push({ code: 'browser', message: r.support.message });
  if (r.mic && r.mic.ok === false) issues.push({ code: 'mic_' + r.mic.code, message: r.mic.message });
  else if (!r.mic) warn.push({ code: 'mic_untested', message: lt('The microphone was not tested.') });
  if (r.camera && r.camera.ok === false)
    warn.push({ code: 'camera_' + r.camera.code, message: r.camera.message });
  if (r.speaker && r.speaker.heard === false)
    warn.push({
      code: 'speaker_not_heard',
      message: lt('You did not hear the test tone. Check the volume and output device.'),
    });
  if (r.network && r.network.tier === 'poor')
    warn.push({
      code: 'network_poor',
      message: lt('Your connection looks weak. Audio-only mode is recommended.'),
    });
  const ready = issues.length === 0;
  return {
    ready,
    canJoinListenOnly: true,
    recommendAudioOnly: !!(r.network && r.network.tier === 'poor') || (r.camera && r.camera.ok === false),
    issues,
    warnings: warn,
  };
}
// Deterministic test tone: a sine with 10 ms fade in and out so the speaker does not click.
export function toneSpec({ hz = 440, ms = 900, gain = 0.2 } = {}) {
  return {
    hz: Math.max(100, Math.min(2000, hz)),
    ms: Math.max(200, Math.min(3000, ms)),
    gain: Math.max(0.01, Math.min(0.5, gain)),
  };
}
export function renderTone(spec, sampleRate = 48000) {
  const s = toneSpec(spec),
    n = Math.round((sampleRate * s.ms) / 1000),
    out = new Float32Array(n),
    fade = Math.round(sampleRate * 0.01);
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, i / fade, (n - 1 - i) / fade);
    out[i] = Math.sin((2 * Math.PI * s.hz * i) / sampleRate) * s.gain * env;
  }
  return out;
}
