// B11-004/005/006 browser module: the pre-join device test. Measures the microphone, samples the camera, plays the test tone, probes the network, and sends the numbers to the server for the verdict.
import { h, clear, toast } from '/js/ui.js';
import { api } from '/js/api.js';
import { levelStats, renderTone, toneSpec } from '/js/shared/devices.js';
export default async function (c) {
  const el = h('div', { class: 'card', 'aria-label': 'Device test' }),
    out = h('div', { role: 'status', 'aria-live': 'polite' });
  const meter = h('progress', { max: 1, value: 0, 'aria-label': 'Microphone level' });
  const vid = h('video', {
    autoplay: true,
    muted: true,
    playsinline: true,
    style: 'width:220px;background:#000;border-radius:8px',
    'aria-label': 'Camera preview',
  });
  let stream = null,
    ac = null;
  const caps = () => ({
    secure: !!window.isSecureContext,
    getUserMedia: !!navigator.mediaDevices?.getUserMedia,
    RTCPeerConnection: typeof RTCPeerConnection === 'function',
    getDisplayMedia: !!navigator.mediaDevices?.getDisplayMedia,
    MediaRecorder: typeof MediaRecorder === 'function',
    setSinkId: typeof HTMLMediaElement.prototype.setSinkId === 'function',
  });
  const grid = () => {
    const cv = document.createElement('canvas');
    cv.width = 16;
    cv.height = 9;
    const x = cv.getContext('2d', { willReadFrequently: true });
    x.drawImage(vid, 0, 0, 16, 9);
    const d = x.getImageData(0, 0, 16, 9).data;
    const g = [];
    for (let i = 0; i < d.length; i += 4)
      g.push(Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]));
    return g;
  };
  async function micReadings() {
    const src = ac.createMediaStreamSource(stream),
      an = ac.createAnalyser();
    an.fftSize = 2048;
    src.connect(an);
    const buf = new Float32Array(an.fftSize),
      rs = [];
    for (let i = 0; i < 12; i++) {
      await new Promise(r => setTimeout(r, 250));
      an.getFloatTimeDomainData(buf);
      const s = levelStats(buf);
      rs.push({
        n: s.n,
        rms: s.rms,
        peak: s.peak,
        dbfs: Number.isFinite(s.dbfs) ? s.dbfs : null,
        clipping: s.clipping,
        silent: s.silent,
      });
      meter.value = Math.min(1, s.rms * 6);
    }
    src.disconnect();
    return rs;
  }
  async function tone() {
    const sp = toneSpec({});
    const buf = ac.createBuffer(1, Math.round((ac.sampleRate * sp.ms) / 1000), ac.sampleRate);
    buf.copyToChannel(renderTone(sp, ac.sampleRate), 0);
    const s = ac.createBufferSource();
    s.buffer = buf;
    s.connect(ac.destination);
    s.start();
    await new Promise(r => setTimeout(r, sp.ms + 100));
    return confirm('Did you hear the tone?');
  }
  async function network() {
    const t0 = performance.now();
    try {
      await fetch('/api/v1/b7/embed-theme.css?probe=' + Date.now(), { cache: 'no-store' });
    } catch {
      return { tier: 'bad', rttMs: 9999 };
    }
    const rtt = performance.now() - t0;
    const conn = navigator.connection;
    return {
      tier: rtt > 700 ? 'poor' : rtt > 300 ? 'fair' : 'good',
      rttMs: Math.round(rtt),
      downlinkMbps: conn?.downlink ?? null,
    };
  }
  async function run() {
    clear(out);
    out.append(h('p', {}, 'Testing…'));
    stream?.getTracks().forEach(t => t.stop());
    const report = { caps: caps() };
    ac = ac || new AudioContext();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: 320, height: 180 } });
    } catch (e) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (e2) {
        stream = null;
      }
    }
    if (stream) {
      vid.srcObject = stream;
      const frames = [];
      if (stream.getVideoTracks().length) {
        await new Promise(r => setTimeout(r, 600));
        for (let i = 0; i < 3; i++) {
          frames.push(grid());
          await new Promise(r => setTimeout(r, 300));
        }
        try {
          report.camera = (await api.post('/api/v1/b11/devices/camera/judge', { frames })).result;
        } catch {}
      } else report.camera = { ok: false, code: 'no_frame', message: 'No camera.' };
      if (stream.getAudioTracks().length) {
        try {
          report.mic = (
            await api.post('/api/v1/b11/devices/microphone/judge', { readings: await micReadings() })
          ).result;
        } catch {}
      }
    }
    report.speaker = { heard: await tone() };
    report.network = await network();
    const v = (await api.post(`/api/v1/sessions/${c.sid}/b11/prejoin-test`, report)).result;
    clear(out).append(
      h('p', {}, v.ready ? '✔ You are ready to join.' : '✖ Fix this before joining:'),
      h(
        'ul',
        {},
        [...v.issues, ...v.warnings].map(x => h('li', {}, x.message)),
      ),
      v.recommendAudioOnly ? h('p', {}, 'Tip: join with audio only for a steadier connection.') : null,
    );
    stream?.getTracks().forEach(t => t.stop());
  }
  el.append(
    h('h4', {}, 'Test my devices'),
    vid,
    h('div', {}, meter),
    h('button', { onclick: () => run().catch(e => toast('Test failed: ' + e.message, true)) }, 'Run test'),
    out,
  );
  return {
    el,
    stop() {
      stream?.getTracks().forEach(t => t.stop());
      ac?.close();
    },
  };
}
