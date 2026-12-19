// B8-120 client: two local RTCPeerConnections exchange a message; reports pass/fail and ms only.
export async function runSelfTest(timeoutMs = 5000) {
  const t0 = performance.now();
  let a, b;
  try {
    a = new RTCPeerConnection({ iceServers: [] });
    b = new RTCPeerConnection({ iceServers: [] });
    a.onicecandidate = e => e.candidate && b.addIceCandidate(e.candidate).catch(() => {});
    b.onicecandidate = e => e.candidate && a.addIceCandidate(e.candidate).catch(() => {});
    const got = new Promise((ok, no) => {
      b.ondatachannel = ev => {
        ev.channel.onmessage = m => (m.data === 'ping' ? ok() : no(new Error('bad')));
      };
      setTimeout(() => no(new Error('timeout')), timeoutMs);
    });
    const ch = a.createDataChannel('b8');
    ch.onopen = () => ch.send('ping');
    await a.setLocalDescription(await a.createOffer());
    await b.setRemoteDescription(a.localDescription);
    await b.setLocalDescription(await b.createAnswer());
    await a.setRemoteDescription(b.localDescription);
    await got;
    return { ok: true, ms: Math.round(performance.now() - t0) };
  } catch {
    return { ok: false, ms: Math.min(60000, Math.round(performance.now() - t0)) };
  } finally {
    try {
      a?.close();
      b?.close();
    } catch {}
  }
}
export default async function ({ api }) {
  window.__lcB8 = Object.assign(window.__lcB8 || {}, { webrtc: { run: runSelfTest } });
  if (typeof RTCPeerConnection === 'undefined') return;
  const day = new Date().toISOString().slice(0, 10);
  let last = null;
  try {
    last = localStorage.getItem('lc_b8_webrtc');
  } catch {}
  if (last === day) return;
  const r = await runSelfTest();
  try {
    localStorage.setItem('lc_b8_webrtc', day);
  } catch {}
  api.post('/api/v1/b8/browser/webrtc-test', r).catch(() => {});
}
