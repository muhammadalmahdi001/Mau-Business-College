// Video quality planning for classes where everyone has a different connection.
// Pure functions (no DOM, no network) so the room, the tests and the server can share them.
//
// The idea in one paragraph: nobody ever uploads one video stream per viewer.
//  - With the media server (SFU) a person uploads ONE camera stream, in two or three sizes (simulcast).
//    The server hands every viewer the size that viewer asked for and can carry.
//  - Without the media server (direct connections) the uploader splits a small upload budget between
//    viewers, gives the biggest share to whoever is watching them large (pinned / speaking / screen
//    share), and sends audio only to the rest.
//  - Every viewer chooses a ceiling (Auto, 144p … 2160p) and the room also lowers it when the
//    download cannot carry it. Screen shares are always protected before camera tiles.

// height -> typical camera bitrate in kbps at 16:9 (video only; audio is added separately)
export const LADDER = [
  { h: 144, w: 256, kbps: 80, fps: 15 },
  { h: 240, w: 426, kbps: 180, fps: 15 },
  { h: 360, w: 640, kbps: 400, fps: 24 },
  { h: 480, w: 854, kbps: 700, fps: 24 },
  { h: 720, w: 1280, kbps: 1500, fps: 30 },
  { h: 1080, w: 1920, kbps: 3000, fps: 30 },
  { h: 1440, w: 2560, kbps: 5500, fps: 30 },
  { h: 2160, w: 3840, kbps: 11000, fps: 30 },
];
export const HEIGHTS = LADDER.map(r => r.h);
export const AUDIO_KBPS = 24; // speech at Opus ~24 kbps; kept on every connection
// A shared screen is mostly still, so it costs less than a camera of the same size.
export const SCREEN_FACTOR = 0.45;
export const SAFETY = 0.75; // never plan to use more than 75% of what was measured

const rung = h => LADDER.find(r => r.h === h) || LADDER[0];
export const normalizeHeight = h => {
  const n = Number(h);
  if (!Number.isFinite(n) || n <= 0) return null;
  let best = LADDER[0].h;
  for (const r of LADDER) if (r.h <= n) best = r.h;
  return best;
};
export const labelFor = h => (h ? `${h}p` : 'Auto');

// Highest rung whose bitrate fits into `kbps`.
export function affordableHeight(kbps, { floor = 0 } = {}) {
  let best = floor ? rung(floor).h : 0;
  for (const r of LADDER) if (r.kbps <= kbps) best = Math.max(best, r.h);
  return best;
}

// A person's own choice: 'auto' or a height. Returns the ceiling in pixels.
export const ceilingFromChoice = (choice, measuredKbps) => {
  if (choice && choice !== 'auto') return normalizeHeight(choice) || 360;
  return affordableHeight((measuredKbps ?? 600) * SAFETY) || 144;
};

// ---- SENDING -----------------------------------------------------------------------------
// With a media server: which sizes should this camera publish? One stream, up to three layers.
// The layers together must fit the uplink; the top one is capped by the person's own choice.
export function publishPlan({ uplinkKbps = 600, choice = 'auto', screen = false } = {}) {
  const budget = Math.max(0, uplinkKbps * SAFETY - AUDIO_KBPS - (screen ? 150 : 0));
  if (budget < LADDER[0].kbps)
    return { layers: [], totalKbps: 0, audioOnly: true, reason: 'uplink_too_low_for_video' };
  const cap = choice && choice !== 'auto' ? normalizeHeight(choice) : LADDER[LADDER.length - 1].h;
  // The top layer is the largest rung that leaves room for a thumbnail layer beneath it.
  let top = 0;
  for (const r of LADDER) {
    if (r.h > cap) break;
    const rest = r.h > 144 ? LADDER[0].kbps : 0;
    if (r.kbps + rest <= budget) top = r.h;
  }
  if (!top) top = LADDER[0].h;
  const layers = [rung(top)];
  if (top >= 360) layers.unshift(rung(top >= 1080 ? 360 : top >= 720 ? 240 : 144));
  if (top > 144 && !layers.some(l => l.h === 144)) layers.unshift(rung(144));
  // Drop the middle layer if the total would not fit.
  let total = layers.reduce((s, l) => s + l.kbps, 0);
  while (total > budget && layers.length > 1) {
    layers.splice(layers.length > 2 ? 1 : 0, 1);
    total = layers.reduce((s, l) => s + l.kbps, 0);
  }
  return {
    layers: layers.map(l => ({ ...l })),
    totalKbps: total,
    audioOnly: false,
    topHeight: layers[layers.length - 1].h,
    reason: 'ok',
  };
}

// Without a media server: how to split a small upload between viewers.
// viewers: [{ id, want, priority }] — want = largest height that viewer asks for (0 = audio only),
// priority: 3 screen/pinned, 2 speaking, 1 on screen, 0 off screen.
export function meshPlan({ uplinkKbps = 600, viewers = [], audioKbps = 20, maxVideoPeers = 4 } = {}) {
  const out = new Map(viewers.map(v => [v.id, { id: v.id, height: 0, kbps: 0 }]));
  let budget = uplinkKbps * SAFETY - audioKbps * viewers.length;
  const order = [...viewers].sort(
    (a, b) => (b.priority || 0) - (a.priority || 0) || String(a.id).localeCompare(String(b.id)),
  );
  const eligible = order.filter(v => (v.want || 0) >= 144).slice(0, maxVideoPeers);
  // everyone who gets video starts at 144p …
  for (const v of eligible) {
    if (budget >= LADDER[0].kbps) {
      out.get(v.id).height = 144;
      out.get(v.id).kbps = LADDER[0].kbps;
      budget -= LADDER[0].kbps;
    }
  }
  // … then the most important viewers are lifted, one at a time, as far as they asked for.
  for (const v of eligible) {
    const o = out.get(v.id);
    if (!o.height) continue;
    const top = normalizeHeight(v.want) || 144;
    for (const r of LADDER) {
      if (r.h <= o.height || r.h > top) continue;
      const cost = r.kbps - o.kbps;
      if (cost > budget) break;
      budget -= cost;
      o.height = r.h;
      o.kbps = r.kbps;
    }
  }
  const used = [...out.values()].reduce((s, o) => s + o.kbps, 0) + audioKbps * viewers.length;
  return {
    perViewer: [...out.values()],
    usedKbps: Math.round(used),
    budgetKbps: Math.round(uplinkKbps * SAFETY),
    audioOnlyFor: [...out.values()].filter(o => !o.height).map(o => o.id),
  };
}

// ---- RECEIVING ---------------------------------------------------------------------------
// tiles: [{ id, kind: 'screen' | 'main' | 'strip' | 'thumb' | 'hidden' }]. Returns the height to ask for
// per tile (0 = pause that video, keep its audio). Screen shares come first, then the main tile.
export function receivePlan({ downlinkKbps = 1000, tiles = [], choice = 'auto' } = {}) {
  const userMax = choice && choice !== 'auto' ? normalizeHeight(choice) : LADDER[LADDER.length - 1].h;
  let budget = downlinkKbps * SAFETY - AUDIO_KBPS * tiles.length;
  const want = { screen: 1080, main: 720, strip: 240, thumb: 144, hidden: 0 };
  const minimum = { screen: 480, main: 360, strip: 144, thumb: 144, hidden: 0 };
  const rank = { screen: 0, main: 1, strip: 2, thumb: 3, hidden: 4 };
  const order = [...tiles].sort((a, b) => rank[a.kind] - rank[b.kind]);
  const out = new Map(tiles.map(t => [t.id, 0]));
  // first pass: the minimum each tile deserves, most important first
  const cost = (t, h) => rung(h).kbps * (t.kind === 'screen' ? SCREEN_FACTOR : 1);
  for (const t of order) {
    const m = Math.min(minimum[t.kind], userMax);
    if (!m) continue;
    const h = normalizeHeight(m);
    if (budget >= cost(t, h)) {
      out.set(t.id, h);
      budget -= cost(t, h);
    } else if (budget >= cost(t, 144)) {
      out.set(t.id, 144);
      budget -= cost(t, 144);
    }
  }
  // second pass: raise tiles toward what they want, most important first
  for (const t of order) {
    const cur = out.get(t.id);
    if (!cur) continue;
    const target = Math.min(want[t.kind], userMax);
    for (const r of LADDER) {
      if (r.h <= out.get(t.id) || r.h > target) continue;
      const extra = cost(t, r.h) - cost(t, out.get(t.id));
      if (extra <= budget) {
        budget -= extra;
        out.set(t.id, r.h);
      } else break;
    }
  }
  return {
    heights: Object.fromEntries(out),
    leftKbps: Math.max(0, Math.round(budget)),
    pausedIds: [...out].filter(([, h]) => !h).map(([id]) => id),
  };
}

// What the network readings say about a connection (kbps up / down). Used by the Auto choice.
export function tierFromKbps(kbps) {
  const h = affordableHeight(kbps * SAFETY);
  return h >= 720 ? 'good' : h >= 360 ? 'fair' : h >= 144 ? 'poor' : 'audio';
}

// Sender-side settings for one RTCRtpSender, given the plan: bitrate cap, size reduction, frame rate.
export function senderParams(height, captureHeight = 720, { screen = false } = {}) {
  if (!height) return { active: false };
  const r = rung(height);
  const scale = Math.max(1, captureHeight / r.h);
  return {
    active: true,
    maxBitrate: Math.round((screen ? r.kbps * 0.7 : r.kbps) * 1000),
    scaleResolutionDownBy: +scale.toFixed(3),
    maxFramerate: screen ? Math.min(15, r.fps) : r.fps,
  };
}

// Rough data use per hour so people can choose a quality with their bundle in mind.
export const mbPerHour = h =>
  Math.round(((rung(normalizeHeight(h) || 144).kbps + AUDIO_KBPS) * 3600) / 8 / 1024);
