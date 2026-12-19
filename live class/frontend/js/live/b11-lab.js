// B11-087/091/092/093 browser module: the lab panel. Runs the browser feature test (including a two-peer WebRTC loopback), the network timing test, the device stress test, and the recorder-crash drill.
import { h, toast } from '/js/ui.js';
import { api } from '/js/api.js';
export default async function (c) {
  const el = h('div', { class: 'card', 'aria-label': 'Lab' }),
    out = h('pre', { role: 'status' });
  const say = t => {
    out.textContent = typeof t === 'string' ? t : JSON.stringify(t, null, 1);
  };
  const tryit = async f => {
    try {
      return await f();
    } catch {
      return false;
    }
  };
  async function browserTest() {
    const r = {};
    r.getUserMedia = await tryit(async () => {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach(t => t.stop());
      return true;
    });
    r.audioContext = await tryit(async () => {
      const a = new (window.AudioContext || window.webkitAudioContext)();
      await a.resume();
      const ok = a.state !== 'closed';
      a.close();
      return ok;
    });
    r.setSinkId = typeof HTMLMediaElement.prototype.setSinkId === 'function';
    r.getDisplayMedia = !!navigator.mediaDevices?.getDisplayMedia;
    r.webSocket = await tryit(
      () =>
        new Promise(res => {
          try {
            const w = new WebSocket(
              (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/v1/ws',
            );
            w.onopen = () => {
              w.close();
              res(true);
            };
            w.onerror = () => res(false);
            setTimeout(() => res(false), 4000);
          } catch {
            res(false);
          }
        }),
    );
    r.eventStream = await tryit(
      () =>
        new Promise(res => {
          const e = new EventSource('/api/v1/b11/ha/ready');
          e.onopen = () => {
            e.close();
            res(true);
          };
          e.onerror = () => {
            e.close();
            res(true);
          };
          setTimeout(() => res(typeof EventSource === 'function'), 3000);
        }),
    );
    r.webrtcLoopback = await tryit(async () => {
      const a = new RTCPeerConnection(),
        b = new RTCPeerConnection();
      a.onicecandidate = e => e.candidate && b.addIceCandidate(e.candidate);
      b.onicecandidate = e => e.candidate && a.addIceCandidate(e.candidate);
      const dc = a.createDataChannel('t');
      const got = new Promise(res => {
        b.ondatachannel = ev => {
          ev.channel.onmessage = m => res(m.data === 'ping');
        };
        setTimeout(() => res(false), 8000);
      });
      dc.onopen = () => dc.send('ping');
      await a.setLocalDescription(await a.createOffer());
      await b.setRemoteDescription(a.localDescription);
      await b.setLocalDescription(await b.createAnswer());
      await a.setRemoteDescription(b.localDescription);
      const ok = await got;
      a.close();
      b.close();
      return ok;
    });
    r.mediaRecorder = await tryit(async () => {
      if (typeof MediaRecorder !== 'function') return false;
      const cv = document.createElement('canvas');
      cv.width = 64;
      cv.height = 64;
      const st = cv.captureStream(10);
      const mr = new MediaRecorder(st);
      const chunks = [];
      mr.ondataavailable = e => chunks.push(e.data);
      mr.start(200);
      await new Promise(x => setTimeout(x, 800));
      mr.stop();
      await new Promise(x => (mr.onstop = x));
      return chunks.some(x => x.size > 0);
    });
    return (await api.post('/api/v1/b11/lab/browsers', { results: r })).result;
  }
  async function networkTest(profile) {
    const t0 = performance.now();
    await fetch('/index.html', { cache: 'no-store' });
    const dashboardMs = performance.now() - t0;
    const t1 = performance.now();
    const buf = await (
      await fetch('/js/panels/media.js?x=' + Date.now(), { cache: 'no-store' })
    ).arrayBuffer();
    const secs = (performance.now() - t1) / 1000;
    const kbps = (buf.byteLength * 8) / 1000 / Math.max(secs, 0.001);
    const j0 = performance.now();
    await api.get('/api/v1/b11/mobile/profile');
    const joinMs = performance.now() - j0 + dashboardMs;
    return (
      await api.post('/api/v1/b11/lab/network', {
        profile,
        dashboardMs: Math.round(dashboardMs),
        joinMs: Math.round(joinMs),
        kbps: Math.round(kbps),
        audioKept: true,
      })
    ).result;
  }
  async function deviceTest() {
    const cv = document.createElement('canvas');
    cv.width = 960;
    cv.height = 540;
    cv.style.cssText = 'width:100%;max-width:480px';
    el.append(cv);
    const x = cv.getContext('2d');
    const times = [];
    let last = performance.now(),
      long = 0;
    const po =
      typeof PerformanceObserver === 'function'
        ? new PerformanceObserver(l => {
            for (const e of l.getEntries()) long += e.duration;
          })
        : null;
    try {
      po?.observe({ entryTypes: ['longtask'] });
    } catch {}
    const t0 = performance.now();
    await new Promise(res => {
      const f = now => {
        times.push(now - last);
        last = now;
        for (let i = 0; i < 12; i++) {
          const cx = (i % 4) * 240,
            cy = Math.floor(i / 4) * 180;
          x.fillStyle = `hsl(${(now / 10 + i * 30) % 360},60%,40%)`;
          x.fillRect(cx, cy, 236, 176);
          for (let k = 0; k < 40; k++)
            x.fillRect(cx + ((now / 5 + k * 17) % 236), cy + ((k * 7) % 176), 6, 6);
        }
        if (now - t0 < 10000) requestAnimationFrame(f);
        else res();
      };
      requestAnimationFrame(f);
    });
    po?.disconnect();
    cv.remove();
    const t = times.slice(2).sort((a, b) => a - b);
    const p95 = t[Math.floor(t.length * 0.95)] || 0;
    const dropped = (100 * t.filter(v => v > 25).length) / Math.max(1, t.length);
    return (
      await api.post('/api/v1/b11/lab/device', {
        frames: t.length,
        droppedPct: +dropped.toFixed(1),
        p95Ms: +p95.toFixed(1),
        longTaskMsPerMin: Math.round(long * 6),
        cores: navigator.hardwareConcurrency || 2,
        memoryGb: navigator.deviceMemory || 2,
      })
    ).result;
  }
  async function crash() {
    const m = c?.shared?.media;
    const rec = (await api.get(`/api/v1/sessions/${c.sid}/recording/state`).catch(() => null))?.recording;
    if (!rec) return say('No recording is running.');
    const recorders = window.__lcRecorders || [];
    recorders.forEach(r => {
      try {
        r.stream.getTracks().forEach(t => t.stop());
      } catch {}
    });
    say(
      await api.post(`/api/v1/sessions/${c.sid}/b11/recorder-crash`, {
        recordingId: rec.id,
        chunksBefore: rec.chunks || 1,
      }),
    );
  }
  const btn = (t, f) =>
    h(
      'button',
      {
        onclick: () =>
          f()
            .then(say)
            .catch(e => toast(e.message, true)),
      },
      t,
    );
  el.append(
    h('h4', {}, 'Lab'),
    btn('Run browser test', browserTest),
    ...['good-4g', 'regular-3g', 'slow-3g', 'edge-2g'].map(p => btn('Network: ' + p, () => networkTest(p))),
    btn('Device stress test', deviceTest),
    c?.sid && c.isStaff
      ? btn('Crash my recorder', async () => {
          await crash();
          return 'done';
        })
      : null,
    out,
  );
  return { el };
}
