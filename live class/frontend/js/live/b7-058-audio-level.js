// B7-058 client: while the microphone is unmuted, post a loudness number (0..1) every 5 s. No audio leaves the browser. Staff are not measured.
export default async function (c) {
  if (c.isStaff) return {};
  let ctxA = null,
    an = null,
    timer = null,
    buf = null;
  const stream = () => c.media?.localStream || c.media?.getLocalStream?.() || null;
  const level = () => {
    if (!an) return 0;
    an.getByteTimeDomainData(buf);
    let s = 0;
    for (const v of buf) {
      const x = (v - 128) / 128;
      s += x * x;
    }
    return Math.min(1, Math.sqrt(s / buf.length) * 3);
  };
  const tick = () => {
    const st = stream();
    const track = st?.getAudioTracks?.()[0];
    if (!track) return;
    const muted = !track.enabled;
    if (!an && st) {
      try {
        ctxA = new (window.AudioContext || window.webkitAudioContext)();
        an = ctxA.createAnalyser();
        an.fftSize = 512;
        buf = new Uint8Array(an.fftSize);
        ctxA.createMediaStreamSource(st).connect(an);
      } catch {
        return;
      }
    }
    c.api
      .post(`/api/v1/sessions/${c.sid}/b7/audio-level`, {
        level: muted ? 0 : Math.round(level() * 100) / 100,
        muted,
      })
      .catch(() => {});
  };
  timer = setInterval(tick, 5000);
  return {
    stop() {
      clearInterval(timer);
      try {
        ctxA?.close();
      } catch {}
    },
  };
}
