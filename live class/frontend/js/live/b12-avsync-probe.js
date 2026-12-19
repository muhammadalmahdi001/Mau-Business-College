// B12-011 (LC-247): measures how far the picture is behind or ahead of the sound for this viewer and reports it to B9-129.
// Method: for the incoming audio and video RTP streams, the average time a unit spends in the receive path over the last interval is (jitter-buffer delay per emitted unit) + (decode time per frame, video only). Positive offset = audio plays ahead of video (picture late), the convention of B9-129 (ITU-R BT.1359: audio at most 45 ms early or 125 ms late).
// The calculation (pathDelays, offsetFromStats, median) is pure and tested in Node. The browser part (RTCPeerConnection.getStats, timers, POST) has not been run in a browser here.
export const pathDelays = (prev, cur) => {
  const d = (a, b) => (b ?? 0) - (a ?? 0);
  const one = (p, c, video) => {
    const emitted = d(p?.jitterBufferEmittedCount, c?.jitterBufferEmittedCount);
    if (!c || emitted <= 0) return null;
    let ms = (d(p?.jitterBufferDelay, c.jitterBufferDelay) / emitted) * 1000;
    if (video) {
      const frames = d(p?.framesDecoded, c.framesDecoded);
      if (frames <= 0) return null;
      ms += (d(p?.totalDecodeTime, c.totalDecodeTime) / frames) * 1000;
    }
    return ms;
  };
  return { audioMs: one(prev?.audio, cur?.audio, false), videoMs: one(prev?.video, cur?.video, true) };
};
export const offsetFromStats = (prev, cur) => {
  const { audioMs, videoMs } = pathDelays(prev, cur);
  return audioMs === null || videoMs === null ? null : Math.round(videoMs - audioMs);
};
export const median = a => {
  const s = a.filter(Number.isFinite).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
export const snapshot = async pc => {
  const out = {};
  (await pc.getStats()).forEach(r => {
    if (r.type === 'inbound-rtp' && !r.isRemote && (r.kind === 'audio' || r.kind === 'video') && !out[r.kind])
      out[r.kind] = r;
  });
  return out;
};
// start({ sessionId, token, base, pcs: () => [RTCPeerConnection], intervalMs, samplesPerReport, fetchImpl }) -> { once(), stop() }
export function start({
  sessionId,
  token,
  base = '',
  pcs,
  intervalMs = 3000,
  samplesPerReport = 10,
  fetchImpl = globalThis.fetch,
}) {
  let prev = null,
    buf = [],
    timer = null,
    taken = 0;
  const sample = async () => {
    const pc = pcs()[0];
    if (!pc) return null;
    const cur = await snapshot(pc);
    const off = prev ? offsetFromStats(prev, cur) : null;
    prev = { audio: cur.audio && { ...cur.audio }, video: cur.video && { ...cur.video } };
    if (off !== null && Math.abs(off) <= 5000) {
      buf.push(off);
      taken++;
    }
    return off;
  };
  const report = async () => {
    if (!buf.length) return null;
    const offsetMs = median(buf);
    const n = buf.length;
    buf = [];
    const r = await fetchImpl(`${base}/api/v1/sessions/${encodeURIComponent(sessionId)}/b9/av-sync`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + token,
        'x-nonce': Math.random().toString(36).slice(2) + Date.now(),
        'x-ts': String(Date.now()),
      },
      body: JSON.stringify({ offsetMs, samples: Math.min(1000, n) }),
    });
    return r.ok ? { offsetMs, samples: n } : null;
  };
  const tick = async () => {
    await sample();
    if (buf.length >= samplesPerReport) await report();
  };
  return {
    once: async () => {
      await sample();
      return report();
    },
    sample,
    report,
    tick,
    stop: () => {
      if (timer) clearInterval(timer);
      timer = null;
    },
    run: () => {
      timer = setInterval(() => tick().catch(() => {}), intervalMs);
      return timer;
    },
    get taken() {
      return taken;
    },
  };
}
export default async function ({ api }) {
  window.__lcB12 = Object.assign(window.__lcB12 || {}, {
    avSync: { start: o => start({ token: api.token, ...o }) },
  });
}
