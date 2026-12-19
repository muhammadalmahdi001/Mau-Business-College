// Draws a faint tiled viewer watermark over any replay <video> on the page. Fetches the viewer's code per recording from the server.
export default async function ({ api, me }) {
  let layer = null,
    cur = null;
  const mk = text => {
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    Object.assign(el.style, {
      position: 'fixed',
      inset: '0',
      pointerEvents: 'none',
      zIndex: 9999,
      opacity: '0.16',
      color: '#888',
      font: '600 14px system-ui',
      overflow: 'hidden',
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))',
      gridAutoRows: '120px',
      transform: 'rotate(-18deg) scale(1.4)',
    });
    for (let i = 0; i < 80; i++) {
      const s = document.createElement('span');
      s.textContent = text;
      s.style.padding = '40px 10px';
      el.append(s);
    }
    return el;
  };
  const tick = async () => {
    const v = document.querySelector('video[data-recording-id]');
    if (!v) {
      layer?.remove();
      layer = null;
      cur = null;
      return;
    }
    const rid = v.dataset.recordingId;
    if (rid === cur) return;
    cur = rid;
    try {
      const w = await api.get('/api/v1/b3/watermark/mine?recordingId=' + encodeURIComponent(rid));
      layer?.remove();
      layer = mk(w.text + ' · ' + new Date().toISOString().slice(0, 10));
      document.body.append(layer);
    } catch {
      cur = null;
    }
  };
  setInterval(tick, 2000);
}
