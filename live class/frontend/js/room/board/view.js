// The drawing surface: viewport (pan and zoom over an unbounded board), the frame guide, and the render loop that paints
// the background, every visible object, and the overlays (selection, previews, laser, spotlight, other people's cursors).
import * as V from './lib/vec.js';
import { primsOf, boundsOf, FRAME } from './lib/scene.js';
import { paintPrim, paintBackground } from './paint.js';

export const MIN_Z = 0.1,
  MAX_Z = 8;
export function createView(ctl) {
  const { canvas, store } = ctl;
  const g = canvas.getContext('2d');
  const v = { x: 0, y: 0, z: 1 };
  ctl.view = v;
  let w = 0,
    h = 0,
    dpr = 1,
    dirty = true,
    raf = 0;
  const redraw = () => {
    dirty = true;
    if (!raf) raf = requestAnimationFrame(frame);
  };
  ctl.requestDraw = redraw;

  let fittedOnce = false;
  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(3, window.devicePixelRatio || 1);
    w = Math.max(100, Math.round(r.width));
    h = Math.max(100, Math.round(r.height));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    // The first fit runs before the tab has been laid out (the canvas is 0 px wide), which left the page at 10%.
    // Fit again once, when the canvas first has a real size.
    if (!fittedOnce && r.width >= 100 && r.height >= 100) {
      fittedOnce = true;
      ctl.fitFrame();
    }
    redraw();
  }
  ctl.size = () => ({ w, h });
  ctl.toWorld = e => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / v.z + v.x, (e.clientY - r.top) / v.z + v.y];
  };
  ctl.toScreen = p => [(p[0] - v.x) * v.z, (p[1] - v.y) * v.z];
  ctl.visibleBox = () => ({ x: v.x, y: v.y, w: w / v.z, h: h / v.z, x2: v.x + w / v.z, y2: v.y + h / v.z });
  ctl.fitFrame = (pad = 24) => {
    const z = V.clamp(Math.min((w - pad * 2) / FRAME.w, (h - pad * 2) / FRAME.h), MIN_Z, MAX_Z);
    v.z = z;
    v.x = FRAME.w / 2 - w / 2 / z;
    v.y = FRAME.h / 2 - h / 2 / z;
    ctl.emit('view');
    redraw();
  };
  ctl.fitContent = () => {
    const objs = store.objects();
    if (!objs.length) return ctl.fitFrame();
    let b = null;
    for (const o of objs) b = V.unionBox(b, boundsOf(o));
    const pad = 40;
    const z = V.clamp(
      Math.min((w - pad * 2) / Math.max(b.w, 50), (h - pad * 2) / Math.max(b.h, 50)),
      MIN_Z,
      2,
    );
    v.z = z;
    v.x = b.x + b.w / 2 - w / 2 / z;
    v.y = b.y + b.h / 2 - h / 2 / z;
    ctl.emit('view');
    redraw();
  };
  ctl.panBy = (dx, dy) => {
    v.x -= dx / v.z;
    v.y -= dy / v.z;
    ctl.emit('view');
    redraw();
  };
  ctl.zoomAt = (factor, sx, sy) => {
    const nz = V.clamp(v.z * factor, MIN_Z, MAX_Z);
    const wx = v.x + sx / v.z,
      wy = v.y + sy / v.z;
    v.z = nz;
    v.x = wx - sx / nz;
    v.y = wy - sy / nz;
    ctl.emit('view');
    redraw();
  };
  ctl.setView = (x, y, z) => {
    v.x = x;
    v.y = y;
    v.z = V.clamp(z, MIN_Z, MAX_Z);
    ctl.emit('view');
    redraw();
  };
  ctl.centreOn = p => {
    v.x = p[0] - w / 2 / v.z;
    v.y = p[1] - h / 2 / v.z;
    ctl.emit('view');
    redraw();
  };
  ctl.viewCentre = () => [v.x + w / 2 / v.z, v.y + h / 2 / v.z];

  const handleSize = 9;
  function drawSelection() {
    const sel = ctl.selectedObjects();
    if (!sel.length) return;
    g.save();
    g.lineWidth = 1.2 / v.z;
    for (const o of sel) {
      const b = boundsOf(o);
      g.strokeStyle = 'rgba(29,95,168,0.55)';
      g.setLineDash([4 / v.z, 3 / v.z]);
      g.strokeRect(b.x, b.y, b.w, b.h);
    }
    g.setLineDash([]);
    const box = ctl.selectionBox();
    if (box && ctl.showHandles()) {
      g.strokeStyle = '#1d5fa8';
      g.lineWidth = 1.6 / v.z;
      g.strokeRect(box.x, box.y, box.w, box.h);
      const s = handleSize / v.z;
      g.fillStyle = '#ffffff';
      for (const hd of ctl.handles(box)) {
        g.beginPath();
        if (hd.id === 'rot') {
          g.arc(hd.p[0], hd.p[1], s * 0.62, 0, Math.PI * 2);
          g.moveTo(box.x + box.w / 2, box.y);
          g.lineTo(hd.p[0], hd.p[1]);
        } else g.rect(hd.p[0] - s / 2, hd.p[1] - s / 2, s, s);
        g.fill();
        g.stroke();
      }
    }
    g.restore();
  }
  ctl.handles = box => {
    const cx = box.x + box.w / 2,
      cy = box.y + box.h / 2;
    const out = [
      { id: 'nw', p: [box.x, box.y] },
      { id: 'ne', p: [box.x2, box.y] },
      { id: 'se', p: [box.x2, box.y2] },
      { id: 'sw', p: [box.x, box.y2] },
      { id: 'n', p: [cx, box.y] },
      { id: 'e', p: [box.x2, cy] },
      { id: 's', p: [cx, box.y2] },
      { id: 'w', p: [box.x, cy] },
      { id: 'rot', p: [cx, box.y - 28 / v.z] },
    ];
    return out;
  };

  function drawOverlays(now) {
    // highlighted edges (the diagram pop-up colours the edge that belongs to the field being edited)
    if (ctl.highlight?.length) {
      g.save();
      g.lineWidth = 6 / v.z;
      g.lineCap = 'round';
      g.strokeStyle = ctl.highlightColor || '#e08a00';
      g.globalAlpha = 0.75;
      for (const [a, b] of ctl.highlight) {
        g.beginPath();
        g.moveTo(a[0], a[1]);
        g.lineTo(b[0], b[1]);
        g.stroke();
      }
      g.restore();
    }
    for (const m of ctl.preview || []) paintPrim(g, m, { resolveImage: ctl.resolveImage, redraw });
    if (ctl.guides?.length) {
      g.save();
      g.strokeStyle = '#d6409f';
      g.lineWidth = 1 / v.z;
      g.setLineDash([5 / v.z, 4 / v.z]);
      for (const [a, b] of ctl.guides) {
        g.beginPath();
        g.moveTo(a[0], a[1]);
        g.lineTo(b[0], b[1]);
        g.stroke();
      }
      g.restore();
    }
    if (ctl.marquee) {
      const m = ctl.marquee;
      g.save();
      g.fillStyle = 'rgba(29,95,168,0.08)';
      g.strokeStyle = '#1d5fa8';
      g.lineWidth = 1 / v.z;
      g.setLineDash([4 / v.z, 3 / v.z]);
      if (m.poly) {
        g.beginPath();
        m.poly.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
        g.closePath();
      } else {
        g.beginPath();
        g.rect(m.x, m.y, m.w, m.h);
      }
      g.fill();
      g.stroke();
      g.restore();
    }
    // laser trails fade out
    for (const [id, tr] of ctl.lasers) {
      tr.pts = tr.pts.filter(p => now - p[2] < 900);
      if (!tr.pts.length) {
        ctl.lasers.delete(id);
        continue;
      }
      g.save();
      g.lineCap = 'round';
      for (let i = 1; i < tr.pts.length; i++) {
        const age = (now - tr.pts[i][2]) / 900;
        g.strokeStyle = tr.color;
        g.globalAlpha = Math.max(0, 1 - age);
        g.lineWidth = (7 * (1 - age) + 1.5) / Math.sqrt(v.z);
        g.beginPath();
        g.moveTo(tr.pts[i - 1][0], tr.pts[i - 1][1]);
        g.lineTo(tr.pts[i][0], tr.pts[i][1]);
        g.stroke();
      }
      const last = tr.pts[tr.pts.length - 1];
      g.globalAlpha = 1;
      g.fillStyle = tr.color;
      g.beginPath();
      g.arc(last[0], last[1], 7 / Math.sqrt(v.z), 0, Math.PI * 2);
      g.fill();
      g.restore();
      redraw();
    }
    for (const [id, c] of ctl.cursors) {
      if (now - c.at > 6000) {
        ctl.cursors.delete(id);
        continue;
      }
      g.save();
      g.fillStyle = '#1d5fa8';
      g.beginPath();
      g.arc(c.x, c.y, 5 / v.z, 0, Math.PI * 2);
      g.fill();
      g.font = `${12 / v.z}px sans-serif`;
      g.fillStyle = '#1d5fa8';
      g.fillText(c.name || '', c.x + 8 / v.z, c.y - 6 / v.z);
      g.restore();
    }
  }

  function frame() {
    raf = 0;
    if (!dirty) return;
    dirty = false;
    const now = performance.now();
    const st = store.st;
    const dark = !!(st.meta.dark || ctl.prefs?.highContrast);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = dark ? '#16241f' : '#ffffff';
    g.fillRect(0, 0, w, h);
    g.save();
    g.scale(v.z, v.z);
    g.translate(-v.x, -v.y);
    const box = ctl.visibleBox();
    paintBackground(g, st.meta.bg, box, dark, v.z);
    // the 960 x 540 frame is the slide: a faint guide so people know what a full-screen picture will contain
    if (ctl.showFrame) {
      g.save();
      g.strokeStyle = dark ? '#4a6b5e' : '#9fb4aa';
      g.lineWidth = 1.5 / v.z;
      g.setLineDash([10 / v.z, 8 / v.z]);
      g.strokeRect(0, 0, FRAME.w, FRAME.h);
      g.restore();
    }
    const spot = ctl.spot;
    const opts = { resolveImage: ctl.resolveImage, redraw };
    for (const id of st.scene.order) {
      const o = st.scene.map[id];
      if (o.hidden && !ctl.store.mine(o) && !ctl.c.isStaff) continue;
      const b = boundsOf(o);
      if (b.x2 < box.x || b.x > box.x2 || b.y2 < box.y || b.y > box.y2) continue;
      const ghost = ctl.ghosts.get(id);
      g.save();
      if (o.state === 'pending') g.globalAlpha = 0.6;
      if (ghost) {
        const c = V.boxCentre(b);
        g.translate(c[0] + ghost.dx, c[1] + ghost.dy);
        if (ghost.rot) g.rotate(ghost.rot);
        if (ghost.sc && ghost.sc !== 1) g.scale(ghost.sc, ghost.sc);
        g.translate(-c[0], -c[1]);
      }
      for (const m of primsOf(o)) paintPrim(g, m, opts);
      g.restore();
    }
    drawSelection();
    drawOverlays(now);
    g.restore();
    if (spot && spot.page === st.page) {
      // dim everything except the spotlight region
      g.save();
      g.fillStyle = 'rgba(8,16,13,0.62)';
      const x = (spot.x - v.x) * v.z,
        y = (spot.y - v.y) * v.z,
        sw = spot.w * v.z,
        sh = spot.h * v.z;
      g.beginPath();
      g.rect(0, 0, w, h);
      g.rect(x, y, sw, sh);
      g.fill('evenodd');
      g.restore();
    }
  }
  ctl.redrawNow = () => {
    dirty = true;
    frame();
  };
  // timers on the board tick: redraw twice a second, but only while one is on this page
  let tick = null;
  const ensureTick = () => {
    const has = store.objects().some(o => o.k === 'timer');
    if (has && !tick) tick = setInterval(redraw, 500);
    else if (!has && tick) {
      clearInterval(tick);
      tick = null;
    }
  };
  store.subscribe(ensureTick);
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  ctl.destroyView = () => {
    ro.disconnect();
    clearInterval(tick);
    tick = null;
  };
  store.subscribe(() => redraw());
  resize();
  ctl.fitFrame();
}
