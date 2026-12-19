// Canvas painter: draws prims (the same ones the server turns into SVG and PDF) onto a 2D canvas.
import { FONT_STACK } from './lib/scene.js';

const imgCache = new Map();
export function imageFor(src, resolve, redraw) {
  const url = resolve ? resolve(src) : src;
  if (!url) return null; // not fetched yet: the resolver asks for a redraw when it arrives
  let e = imgCache.get(url);
  if (!e) {
    e = { img: new Image(), ok: false };
    e.img.onload = () => {
      e.ok = true;
      redraw?.();
    };
    e.img.onerror = () => (e.bad = true);
    e.img.src = url;
    imgCache.set(url, e);
  }
  return e.ok ? e.img : null;
}
export function clearImageCache() {
  imgCache.clear();
}
function pathTo(g, pts, closed, smooth) {
  g.beginPath();
  if (!pts.length) return;
  g.moveTo(pts[0][0], pts[0][1]);
  if (pts.length < 3 || !smooth || closed) {
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  } else {
    for (let i = 1; i < pts.length - 1; i++)
      g.quadraticCurveTo(
        pts[i][0],
        pts[i][1],
        (pts[i][0] + pts[i + 1][0]) / 2,
        (pts[i][1] + pts[i + 1][1]) / 2,
      );
    g.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  }
  if (closed) g.closePath();
}
export function paintPrim(g, m, { resolveImage, redraw, minWidth = 0 } = {}) {
  g.save();
  if (m.op != null && m.op < 1) g.globalAlpha = m.op;
  if (m.hl) g.globalCompositeOperation = 'multiply';
  g.lineCap = m.hl ? 'butt' : 'round';
  g.lineJoin = 'round';
  g.setLineDash(m.dash || []);
  if (m.t === 'path') {
    if (m.pts.length === 1) {
      g.fillStyle = m.stroke || '#000';
      g.beginPath();
      g.arc(m.pts[0][0], m.pts[0][1], Math.max(0.5, (m.w || 2) / 2), 0, Math.PI * 2);
      g.fill();
    } else if (m.pts.length > 1) {
      pathTo(g, m.pts, m.closed, m.smooth);
      if (m.fill) {
        g.fillStyle = m.fill;
        g.fill();
      }
      if (m.stroke && (m.w || 0) > 0) {
        g.strokeStyle = m.stroke;
        g.lineWidth = Math.max(m.w, minWidth);
        g.stroke();
      }
    }
  } else if (m.t === 'ellipse') {
    g.beginPath();
    const full = m.a0 == null || m.a1 == null || Math.abs(m.a1 - m.a0) >= Math.PI * 2 - 1e-6;
    g.ellipse(
      m.c[0],
      m.c[1],
      Math.max(0.01, m.rx),
      Math.max(0.01, m.ry),
      m.rot || 0,
      full ? 0 : m.a0,
      full ? Math.PI * 2 : m.a1,
    );
    if (m.fill) {
      g.fillStyle = m.fill;
      g.fill();
    }
    if (m.stroke && (m.w || 0) > 0) {
      g.strokeStyle = m.stroke;
      g.lineWidth = Math.max(m.w, minWidth);
      g.stroke();
    }
  } else if (m.t === 'text') {
    const fam = FONT_STACK[m.font] || FONT_STACK.sans;
    g.font = `${m.italic ? 'italic ' : ''}${m.bold ? '700 ' : '400 '}${m.size}px ${fam}`;
    g.textAlign = m.anchor === 'middle' ? 'center' : m.anchor === 'end' ? 'right' : 'left';
    g.textBaseline = 'alphabetic';
    if (m.rot) {
      g.translate(m.p[0], m.p[1]);
      g.rotate(m.rot);
      g.translate(-m.p[0], -m.p[1]);
    }
    if (m.halo) {
      g.strokeStyle = m.halo;
      g.lineWidth = m.size * 0.28;
      g.strokeText(m.s, m.p[0], m.p[1]);
    }
    g.fillStyle = m.color || '#000';
    g.fillText(m.s, m.p[0], m.p[1]);
    if (m.under) {
      const w = g.measureText(m.s).width;
      const x0 = m.anchor === 'middle' ? m.p[0] - w / 2 : m.anchor === 'end' ? m.p[0] - w : m.p[0];
      g.strokeStyle = m.color || '#000';
      g.lineWidth = Math.max(1, m.size / 14);
      g.beginPath();
      g.moveTo(x0, m.p[1] + m.size * 0.12);
      g.lineTo(x0 + w, m.p[1] + m.size * 0.12);
      g.stroke();
    }
  } else if (m.t === 'img') {
    if (m.rot) {
      g.translate(m.p[0], m.p[1]);
      g.rotate(m.rot);
      g.translate(-m.p[0], -m.p[1]);
    }
    const img = imageFor(m.src, resolveImage, redraw);
    if (img) g.drawImage(img, m.p[0], m.p[1], m.w, m.h);
    else {
      g.fillStyle = '#eef2f0';
      g.strokeStyle = '#9aa8a2';
      g.lineWidth = 1;
      g.fillRect(m.p[0], m.p[1], m.w, m.h);
      g.strokeRect(m.p[0], m.p[1], m.w, m.h);
    }
  }
  g.restore();
}
export function paintBackground(g, kind, box, dark, zoom) {
  const col = dark
    ? { grid: '#2d4a40', major: '#3d6a58', dot: '#4a6b5e', lined: '#2d4a40' }
    : { grid: '#e3ebe7', major: '#bcd3c8', dot: '#b7c5be', lined: '#cfd9e4' };
  g.save();
  g.lineWidth = 1 / zoom;
  const lines = (step, c, both) => {
    g.strokeStyle = c;
    g.beginPath();
    for (let y = Math.floor(box.y / step) * step; y <= box.y + box.h; y += step) {
      g.moveTo(box.x, y);
      g.lineTo(box.x + box.w, y);
    }
    if (both)
      for (let x = Math.floor(box.x / step) * step; x <= box.x + box.w; x += step) {
        g.moveTo(x, box.y);
        g.lineTo(x, box.y + box.h);
      }
    g.stroke();
  };
  if (kind === 'grid') lines(40, col.grid, true);
  else if (kind === 'graph') {
    if (zoom > 0.35) lines(20, col.grid, true);
    lines(100, col.major, true);
  } else if (kind === 'lined') lines(36, col.lined, false);
  else if (kind === 'dots' || kind === 'isodots') {
    const step = 30,
      dy = kind === 'isodots' ? step * 0.866 : step;
    if (zoom < 0.3) return g.restore();
    g.fillStyle = col.dot;
    let row = 0;
    for (let y = Math.floor(box.y / dy) * dy; y <= box.y + box.h; y += dy, row++)
      for (
        let x = Math.floor(box.x / step) * step + (kind === 'isodots' && row % 2 ? step / 2 : 0);
        x <= box.x + box.w;
        x += step
      ) {
        g.beginPath();
        g.arc(x, y, 1.6 / Math.sqrt(zoom), 0, Math.PI * 2);
        g.fill();
      }
  }
  g.restore();
}
