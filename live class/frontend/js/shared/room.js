import { lt } from '../learn/i18n.js';
// Pure in-room logic (batch 11): speaker election, tile layouts, connection quality, disconnect and reconnect planning, ICE restart, bandwidth ladder, troubleshooting. No DOM access at import time; the browser modules and the server services both import this file.

// ---- active speaker: exponential moving average per person, a challenger must beat the current speaker by a margin for a minimum time (stops the highlight flickering between two people)
export function electSpeaker(
  state,
  readings,
  now,
  { alpha = 0.4, onLevel = 0.06, margin = 0.05, holdMs = 400, silenceMs = 1800 } = {},
) {
  const st = {
    current: state?.current ?? null,
    since: state?.since ?? now,
    lastVoice: state?.lastVoice ?? 0,
    levels: { ...(state?.levels || {}) },
    challenger: state?.challenger ?? null,
    challengerSince: state?.challengerSince ?? 0,
  };
  for (const [id, lv] of Object.entries(readings || {})) {
    const v = Math.max(0, Math.min(1, Number(lv) || 0));
    st.levels[id] = alpha * v + (1 - alpha) * (st.levels[id] || 0);
  }
  for (const id of Object.keys(st.levels)) if (!(id in (readings || {}))) st.levels[id] *= 1 - alpha; // people who sent nothing fade out
  const ranked = Object.entries(st.levels).sort((a, b) => b[1] - a[1]);
  const [topId, topLv] = ranked[0] || [null, 0];
  let changed = false;
  if (topId && topLv >= onLevel) {
    st.lastVoice = now;
    if (!st.current) {
      st.current = topId;
      st.since = now;
      changed = true;
      st.challenger = null;
    } else if (topId !== st.current) {
      const cur = st.levels[st.current] || 0;
      if (topLv > cur + margin) {
        if (st.challenger !== topId) {
          st.challenger = topId;
          st.challengerSince = now;
        } else if (now - st.challengerSince >= holdMs) {
          st.current = topId;
          st.since = now;
          st.challenger = null;
          changed = true;
        }
      } else st.challenger = null;
    } else st.challenger = null;
  } else if (st.current && now - st.lastVoice > silenceMs) {
    st.current = null;
    st.since = now;
    st.challenger = null;
    changed = true;
  }
  return {
    state: st,
    changed,
    speaking: Object.entries(st.levels)
      .filter(([, v]) => v >= onLevel)
      .map(([k]) => k),
  };
}

// ---- tile layouts. Returns rectangles in pixels for a viewport; ids is the list of participant ids, in a stable order.
function bestGrid(n, W, H, aspect, gap) {
  let best = { cols: 1, rows: n, w: 0, h: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    let w = (W - gap * (cols - 1)) / cols,
      h = w / aspect;
    if (h * rows + gap * (rows - 1) > H) {
      h = (H - gap * (rows - 1)) / rows;
      w = h * aspect;
    }
    if (w * h > best.w * best.h) best = { cols, rows, w, h };
  }
  return best;
}
export function galleryLayout(ids, { w = 1280, h = 720, aspect = 16 / 9, gap = 8 } = {}) {
  const n = ids.length;
  if (!n) return { mode: 'gallery', cells: [] };
  const g = bestGrid(n, w, h, aspect, gap);
  const cells = [];
  const lastRowCount = n - g.cols * (g.rows - 1);
  ids.forEach((id, i) => {
    const row = Math.floor(i / g.cols),
      col = i % g.cols,
      inRow = row === g.rows - 1 ? lastRowCount : g.cols;
    const rowW = inRow * g.w + (inRow - 1) * gap,
      x0 = (w - rowW) / 2,
      totalH = g.rows * g.h + (g.rows - 1) * gap,
      y0 = (h - totalH) / 2;
    cells.push({
      id,
      x: Math.round(x0 + col * (g.w + gap)),
      y: Math.round(y0 + row * (g.h + gap)),
      w: Math.round(g.w),
      h: Math.round(g.h),
      role: 'tile',
    });
  });
  return { mode: 'gallery', cols: g.cols, rows: g.rows, cells };
}
// Speaker layout: one large tile (pinned > featured > active > first) and a strip of the others along the bottom (wide screens: a column on the right).
export function speakerLayout(
  ids,
  {
    w = 1280,
    h = 720,
    pinned = null,
    featured = null,
    active = null,
    aspect = 16 / 9,
    gap = 8,
    stripMax = 6,
  } = {},
) {
  if (!ids.length) return { mode: 'speaker', main: null, cells: [] };
  const main = [pinned, featured, active].find(x => x && ids.includes(x)) || ids[0];
  const others = ids.filter(i => i !== main);
  const shown = others.slice(0, stripMax),
    hidden = others.length - shown.length;
  const wide = w / h > 1.5 && shown.length > 0;
  const cells = [];
  if (!shown.length) {
    const mh = Math.min(h, w / aspect),
      mw = mh * aspect;
    cells.push({
      id: main,
      x: Math.round((w - mw) / 2),
      y: Math.round((h - mh) / 2),
      w: Math.round(mw),
      h: Math.round(mh),
      role: 'main',
    });
    return { mode: 'speaker', main, cells, hidden };
  }
  if (wide) {
    const sw = Math.round(Math.min(w * 0.22, 240)),
      sh = Math.round(sw / aspect);
    const mainW = w - sw - gap;
    const mh = Math.min(h, mainW / aspect),
      mw = mh * aspect;
    cells.push({
      id: main,
      x: Math.round((mainW - mw) / 2),
      y: Math.round((h - mh) / 2),
      w: Math.round(mw),
      h: Math.round(mh),
      role: 'main',
    });
    shown.forEach((id, i) => cells.push({ id, x: w - sw, y: i * (sh + gap), w: sw, h: sh, role: 'strip' }));
  } else {
    const sh = Math.round(Math.min(h * 0.2, 120)),
      sw = Math.round(sh * aspect);
    const mainH = h - sh - gap;
    const mw = Math.min(w, mainH * aspect),
      mh = mw / aspect;
    cells.push({
      id: main,
      x: Math.round((w - mw) / 2),
      y: Math.round((mainH - mh) / 2),
      w: Math.round(mw),
      h: Math.round(mh),
      role: 'main',
    });
    const rowW = shown.length * sw + (shown.length - 1) * gap,
      x0 = Math.max(0, (w - rowW) / 2);
    shown.forEach((id, i) =>
      cells.push({ id, x: Math.round(x0 + i * (sw + gap)), y: h - sh, w: sw, h: sh, role: 'strip' }),
    );
  }
  return { mode: 'speaker', main, cells, hidden };
}
// "tiles" mode: fixed-size tiles that wrap and scroll (nothing shrinks below minW; useful on small phones).
export function tilesLayout(ids, { w = 1280, minW = 200, aspect = 16 / 9, gap = 8 } = {}) {
  const cols = Math.max(1, Math.floor((w + gap) / (minW + gap))),
    tw = Math.floor((w - gap * (cols - 1)) / cols),
    th = Math.round(tw / aspect);
  return {
    mode: 'tiles',
    cols,
    scrollHeight: Math.ceil(ids.length / cols) * (th + gap) - (ids.length ? gap : 0),
    cells: ids.map((id, i) => ({
      id,
      x: (i % cols) * (tw + gap),
      y: Math.floor(i / cols) * (th + gap),
      w: tw,
      h: th,
      role: 'tile',
    })),
  };
}
export const layoutFor = (mode, ids, o = {}) =>
  mode === 'speaker' ? speakerLayout(ids, o) : mode === 'tiles' ? tilesLayout(ids, o) : galleryLayout(ids, o);
// A pin survives only while the person is still in the room; otherwise the layout falls back to the featured speaker.
export const resolvePin = (pinned, ids) => (pinned && ids.includes(pinned) ? pinned : null);

// ---- connection quality
export function qualityScore({ rttMs = 0, lossPct = 0, jitterMs = 0, kbps = null } = {}) {
  // simplified ITU-T G.107 style estimate: effective latency penalises delay and jitter, loss subtracts directly
  const eff = rttMs / 2 + jitterMs * 2 + 10;
  let R = eff < 160 ? 93.2 - eff / 40 : 93.2 - (eff - 120) / 10;
  R -= lossPct * 2.5;
  if (kbps !== null && kbps < 60) R -= (60 - kbps) * 0.4;
  R = Math.max(0, Math.min(100, R));
  const mos = R < 0 ? 1 : 1 + 0.035 * R + R * (R - 60) * (100 - R) * 7e-6;
  const tier = R >= 80 ? 'good' : R >= 60 ? 'fair' : R >= 35 ? 'poor' : 'bad';
  return {
    score: Math.round(R),
    mos: Math.round(Math.max(1, Math.min(4.5, mos)) * 100) / 100,
    tier,
    bars: tier === 'good' ? 4 : tier === 'fair' ? 3 : tier === 'poor' ? 2 : 1,
  };
}
// ---- disconnection warnings: what to show after N seconds without a connection
export function disconnectStage(
  offlineMs,
  { grace = 3000, warn = 8000, urgent = 30000, seatRiskMs = 90000 } = {},
) {
  if (offlineMs < grace) return { stage: 'none', level: 'ok', message: '' };
  if (offlineMs < warn)
    return { stage: 'blip', level: 'info', message: lt('Connection interrupted. Reconnecting…') };
  if (offlineMs < urgent)
    return {
      stage: 'warning',
      level: 'warn',
      message: lt('You are offline. We keep trying; your seat is held.'),
    };
  if (offlineMs < seatRiskMs)
    return {
      stage: 'urgent',
      level: 'error',
      message:
        'Still offline. Check your Wi-Fi or mobile data. Your seat is held for ' +
        Math.max(0, Math.round((seatRiskMs - offlineMs) / 1000)) +
        ' more seconds.',
    };
  return {
    stage: 'seat_at_risk',
    level: 'error',
    message: lt(
      'You have been offline for a while. Your seat may be given to someone else if you do not return soon.',
    ),
  };
}
// ---- reconnect: exponential backoff with full jitter and a ceiling; rng is injectable so a test can be exact
export function backoffDelay(attempt, { base = 500, cap = 15000, jitter = 'full' } = {}, rng = Math.random) {
  const ceil = Math.min(cap, base * 2 ** Math.max(0, attempt));
  return jitter === 'none'
    ? ceil
    : Math.round(jitter === 'equal' ? ceil / 2 + (rng() * ceil) / 2 : rng() * ceil);
}
export function reconnectPlan(
  { attempt = 0, offlineMs = 0, signalling = 'down', peers = [], online = true } = {},
  rng = Math.random,
) {
  const steps = [];
  if (!online)
    return { wait: true, delayMs: 1000, steps: ['wait_for_online_event'], reason: 'browser_offline' };
  if (signalling !== 'up') steps.push('reopen_event_stream');
  const bad = peers.filter(p => ['failed', 'disconnected', 'closed'].includes(p.state));
  if (bad.length) steps.push('rebuild_peers:' + bad.map(p => p.id).join(','));
  if (signalling === 'up' && !bad.length) steps.push('refresh_media_tracks');
  return {
    wait: false,
    delayMs: backoffDelay(attempt, undefined, rng),
    steps,
    giveUp: attempt >= 12 || offlineMs > 10 * 60000,
    attempt,
  };
}
// ---- ICE restart: only when media is actually in trouble or the network really changed; never more than once every 10 s and 5 times per minute
export function iceRestartDecision({
  iceState,
  networkChanged = false,
  now = 0,
  restarts = [],
  polite = true,
  signalingStable = true,
} = {}) {
  const recent = restarts.filter(t => now - t < 60000);
  if (recent.length >= 5) return { restart: false, reason: 'rate_limited' };
  if (recent.length && now - Math.max(...recent) < 10000) return { restart: false, reason: 'too_soon' };
  if (!signalingStable) return { restart: false, reason: 'signalling_not_stable' };
  if (iceState === 'failed') return { restart: true, reason: 'ice_failed', role: 'both' };
  if (networkChanged && ['connected', 'completed', 'disconnected', 'checking'].includes(iceState))
    return {
      restart: true,
      reason: 'network_changed',
      role: polite ? 'polite_peer_offers' : 'impolite_peer_offers',
    };
  if (iceState === 'disconnected') return { restart: false, reason: 'wait_for_self_recovery', waitMs: 4000 };
  return { restart: false, reason: 'healthy' };
}
// ---- bandwidth ladder with hysteresis: step down fast, step up slowly
const LADDER = [
  { tier: 'off', video: false, maxKbps: 0, fps: 0, scale: 0 },
  { tier: 'low', video: true, maxKbps: 120, fps: 12, scale: 4 },
  { tier: 'med', video: true, maxKbps: 350, fps: 20, scale: 2 },
  { tier: 'high', video: true, maxKbps: 900, fps: 30, scale: 1 },
];
export function bandwidthTarget({
  kbps,
  lossPct = 0,
  rttMs = 0,
  current = 'high',
  audioOnly = false,
  goodForMs = 0,
} = {}) {
  if (audioOnly) return { ...LADDER[0], reason: 'audio_only_mode', change: current !== 'off' };
  let want = 3;
  if (kbps !== null && kbps !== undefined) want = kbps < 90 ? 0 : kbps < 220 ? 1 : kbps < 600 ? 2 : 3;
  if (lossPct > 12 || rttMs > 900) want = Math.min(want, 0);
  else if (lossPct > 6 || rttMs > 500) want = Math.min(want, 1);
  else if (lossPct > 2) want = Math.min(want, 2);
  const cur = LADDER.findIndex(l => l.tier === current);
  let next = want;
  if (want > cur) next = goodForMs >= 15000 ? cur + 1 : cur;
  const t = LADDER[Math.max(0, Math.min(3, next))];
  return {
    ...t,
    reason: next < cur ? 'step_down' : next > cur ? 'step_up' : 'hold',
    change: t.tier !== current,
  };
}
// ---- troubleshooting: symptoms in, ranked steps out
export function troubleshoot({
  permission = {},
  support = {},
  network = {},
  devices = {},
  events = [],
} = {}) {
  const t = [];
  const add = (p, code, title, steps) => t.push({ priority: p, code, title, steps });
  if (support.level === 'none')
    add(100, 'browser_unsupported', 'This browser cannot join', [
      'Use the current version of Chrome, Edge, Firefox or Safari.',
    ]);
  if (support.level === 'listen_only' && !support.secure)
    add(95, 'insecure_context', 'The page is not secure', ['Open the class from the https:// address.']);
  if (permission.microphone === 'denied')
    add(90, 'mic_blocked', 'Microphone is blocked', [
      'Allow the microphone in the browser site settings.',
      'Reload the page.',
    ]);
  if (permission.camera === 'denied')
    add(70, 'camera_blocked', 'Camera is blocked', [
      'Allow the camera in site settings, or join with audio only.',
    ]);
  if (devices.microphoneCount === 0)
    add(85, 'no_microphone', 'No microphone found', [
      'Plug in a microphone or headset.',
      'Close other apps that may be using it.',
    ]);
  if (devices.cameraCount === 0)
    add(60, 'no_camera', 'No camera found', ['Plug in a camera, or join with audio only.']);
  if (network.tier === 'bad' || network.tier === 'poor')
    add(80, 'weak_network', 'Your connection is weak', [
      'Move closer to the router or switch to mobile data.',
      'Turn your camera off.',
      'Close downloads and video streams.',
    ]);
  if ((network.lossPct || 0) > 5)
    add(75, 'packet_loss', 'Audio may break up', [
      'Use a cable instead of Wi-Fi if you can.',
      'Switch to audio-only mode.',
    ]);
  const fails = events.filter(e => e.state === 'failed').length;
  if (fails >= 2)
    add(88, 'media_failures', 'The media connection keeps failing', [
      'A firewall may block live media. Try another network or ask IT to allow UDP and TCP 443.',
      'Reload the page.',
    ]);
  if (!t.length)
    add(1, 'no_problem_found', 'No problem found', [
      lt('If something still looks wrong, reload the page and tell your trainer.'),
    ]);
  return t.sort((a, b) => b.priority - a.priority);
}
// ---- replay watch time must be counted in media time, not wall-clock time, so playing at 2x does not double the credit
export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
export function nextRate(cur, dir) {
  const i = PLAYBACK_RATES.indexOf(cur);
  const j = Math.max(0, Math.min(PLAYBACK_RATES.length - 1, (i < 0 ? PLAYBACK_RATES.indexOf(1) : i) + dir));
  return PLAYBACK_RATES[j];
}
export function mediaSeconds(events) {
  // events: [{t (wall ms), pos (media seconds), rate, type: 'play'|'pause'|'seek'|'end'|'tick'}] -> seconds of media actually watched, ignoring seeks
  let watched = 0,
    last = null;
  for (const e of events || []) {
    if (last && last.playing && e.type !== 'seek') {
      const dt = (e.t - last.t) / 1000,
        dpos = e.pos - last.pos;
      watched += Math.max(0, Math.min(dpos, dt * last.rate * 1.1 + 0.5));
    }
    last = { t: e.t, pos: e.pos, rate: e.rate || 1, playing: e.type === 'play' || e.type === 'tick' };
    if (e.type === 'pause' || e.type === 'end') last.playing = false;
  }
  return Math.round(watched * 10) / 10;
}
