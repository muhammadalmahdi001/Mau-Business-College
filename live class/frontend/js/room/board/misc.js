// Other tools: text (typed in place), sticky notes, symbols, laser pointer, hand (pan), and pictures.
import * as V from './lib/vec.js';
import { newId, pick, primsOf, boundsOf } from './lib/scene.js';
import { h } from '../../core/dom.js';

export function createMiscTools(ctl) {
  const { store } = ctl;
  const api = ctl.c.api,
    S = `/api/v1/sessions/${ctl.c.sid}`;

  // ------------------------------------------------------------ text: an editor appears exactly where you click
  let editor = null;
  ctl.editText = (obj, at) => {
    closeEditor(true);
    const sticky = obj?.k === 'sticky';
    const s = ctl.style;
    const pos = obj ? [obj.x, obj.y] : at;
    const size = obj?.size || (sticky ? 16 : s.fontSize);
    const ta = h('textarea', {
      class: 'bd-texted',
      'aria-label': 'Type on the board',
      spellcheck: 'true',
      rows: 1,
      value: obj?.text || '',
    });
    const wrap = ctl.wrap;
    const place = () => {
      const [sx, sy] = ctl.toScreen(
        sticky ? [obj.x - (obj.bw || 170) / 2 + 8, obj.y - (obj.bh || 130) / 2 + 8] : [pos[0], pos[1] - size],
      );
      Object.assign(ta.style, {
        left: `${sx}px`,
        top: `${sy}px`,
        fontSize: `${size * ctl.view.z}px`,
        lineHeight: '1.3',
        color: obj?.color || s.color,
        fontWeight: (obj?.bold ?? s.bold) ? '700' : '400',
        fontStyle: (obj?.italic ?? s.italic) ? 'italic' : 'normal',
        fontFamily:
          obj?.font === 'serif'
            ? 'Fraunces, Georgia, serif'
            : obj?.font === 'mono'
              ? 'monospace'
              : 'Figtree, system-ui, sans-serif',
        minWidth: `${(sticky ? (obj.bw || 170) - 16 : 160) * ctl.view.z}px`,
        width: obj?.bw
          ? `${obj.bw * ctl.view.z}px`
          : sticky
            ? `${((obj.bw || 170) - 16) * ctl.view.z}px`
            : '',
      });
      ta.style.height = 'auto';
      ta.style.height = `${ta.scrollHeight}px`;
    };
    ta.addEventListener('input', place);
    ta.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') closeEditor(false);
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) closeEditor(true);
    });
    ta.addEventListener('blur', () => setTimeout(() => closeEditor(true), 0));
    wrap.append(ta);
    editor = { ta, obj, pos, sticky };
    place();
    ta.focus();
    ta.select();
    ctl.editing = true;
  };
  function closeEditor(commit) {
    if (!editor) return;
    const { ta, obj, pos, sticky } = editor;
    editor = null;
    ctl.editing = false;
    const text = ta.value.replace(/\s+$/g, '');
    ta.remove();
    if (!commit || (!text && !obj)) return;
    const s = ctl.style;
    if (obj) {
      if (!text) store.commit([{ t: 'del', ids: [obj.id] }], { label: 'delete text' });
      else if (text !== obj.text)
        store.commit([{ t: 'upd', id: obj.id, p: { text } }], { label: 'edit text' });
    } else {
      const o = sticky
        ? { id: newId('o'), k: 'sticky', x: pos[0], y: pos[1], text }
        : {
            id: newId('o'),
            k: 'text',
            x: pos[0],
            y: pos[1],
            text,
            size: s.fontSize,
            color: s.color,
            ...(s.bold ? { bold: true } : {}),
            ...(s.italic ? { italic: true } : {}),
            ...(s.under ? { under: true } : {}),
            ...(s.bullet ? { bullet: true } : {}),
            ...(s.font !== 'sans' ? { font: s.font } : {}),
          };
      store.commit([{ t: 'add', o }], { label: 'text' });
    }
  }
  ctl.closeEditor = closeEditor;
  store.subscribe(what => {
    if (editor && (what === 'load' || what === 'remote')) {
      /* the editor is anchored in world space: keep it in place when the view changes */
    }
  });
  ctl.on('view', () => {
    if (!editor) return;
    ctl.closeEditor(true);
  });

  ctl.tools.text = {
    cursor: 'text',
    down(e, p) {
      const hit = pick(store.st.scene, p, 6 / ctl.view.z);
      if (hit && hit.k === 'text' && store.may(hit)) return ctl.editText(hit);
      const s = ctl.snap(p, { objects: false });
      ctl.editText(null, s.p);
    },
  };
  ctl.tools.sticky = {
    cursor: 'copy',
    down(e, p) {
      const s = ctl.snap(p, { objects: false });
      const o = { id: newId('o'), k: 'sticky', x: s.p[0], y: s.p[1], text: '' };
      ctl.editText(null, s.p);
      editor.sticky = true;
      void o;
    },
  };

  // ------------------------------------------------------------ symbols (circuit parts, gates, flowchart shapes, glassware ...)
  ctl.tools.symbol = {
    cursor: 'copy',
    hover(p) {
      if (!ctl.armedSymbol) return;
      const prims = primsOf({
        id: '_sym',
        k: 'symbol',
        sym: ctl.armedSymbol,
        x: p[0],
        y: p[1],
        size: ctl.style.symbolSize,
        color: ctl.style.color,
      });
      ctl.preview = prims.map(m => ({ ...m, op: 0.55 }));
      ctl.requestDraw();
    },
    down(e, p) {
      if (!ctl.armedSymbol) return;
      const s = ctl.snap(p, { objects: false });
      const o = {
        id: newId('o'),
        k: 'symbol',
        sym: ctl.armedSymbol,
        x: s.p[0],
        y: s.p[1],
        size: ctl.style.symbolSize,
        color: ctl.style.color,
      };
      store.commit([{ t: 'add', o }], { label: 'symbol' });
      if (!e.shiftKey) {
        ctl.preview = null;
        ctl.armedSymbol = null;
        ctl.setTool('select');
        ctl.setSelection([o.id]);
      }
    },
    leave() {
      ctl.preview = null;
      ctl.requestDraw();
    },
  };

  // ------------------------------------------------------------ laser pointer (trainer): a fading trail everyone sees
  let laserBuf = [],
    laserTimer = null;
  const sendLaser = () => {
    laserTimer = null;
    if (!laserBuf.length) return;
    const pts = laserBuf.splice(0, 40);
    api
      .post(`${S}/l4/live`, { type: 'laser', page: store.st.page, pts, color: ctl.style.laserColor })
      .catch(() => {});
  };
  const laserAt = p => {
    const now = performance.now();
    let tr = ctl.lasers.get('me');
    if (!tr) ctl.lasers.set('me', (tr = { pts: [], color: ctl.style.laserColor }));
    tr.color = ctl.style.laserColor;
    tr.pts.push([p[0], p[1], now]);
    ctl.requestDraw();
    laserBuf.push([Math.round(p[0]), Math.round(p[1])]);
    if (!laserTimer) laserTimer = setTimeout(sendLaser, 70);
  };
  ctl.tools.laser = {
    cursor: 'none',
    hover(p) {
      if (ctl.c.isStaff && ctl.laserOn) laserAt(p);
    },
    down(e, p) {
      ctl.laserOn = true;
      laserAt(p);
    },
    move(e, p) {
      laserAt(p);
    },
    up() {
      ctl.laserOn = false;
    },
  };
  ctl.remoteLaser = d => {
    const now = performance.now();
    let tr = ctl.lasers.get(d.by);
    if (!tr) ctl.lasers.set(d.by, (tr = { pts: [], color: d.color }));
    tr.color = d.color;
    d.pts.forEach((p, i) => tr.pts.push([p[0], p[1], now - (d.pts.length - i) * 8]));
    ctl.requestDraw();
  };

  ctl.tools.hand = {
    cursor: 'grab',
    down() {
      ctl.panning = true;
    },
    move(e) {
      ctl.panBy(e.movementX || 0, e.movementY || 0);
    },
    up() {
      ctl.panning = false;
    },
  };

  // ------------------------------------------------------------ pictures: shrunk in the browser first, then stored by the server
  async function shrink(file, maxSide = 1600) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k)),
      hh = Math.max(1, Math.round(bmp.height * k));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = hh;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, hh);
    g.drawImage(bmp, 0, 0, w, hh);
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.86));
    return { blob, w, h: hh };
  }
  ctl.addPicture = async (file, at) => {
    const { blob, w, h: hh } = await shrink(file);
    if (blob.size > 1_450_000)
      throw Object.assign(new Error('That picture is too large even after shrinking. Try a smaller one.'), {
        plain: 'That picture is too large even after shrinking. Try a smaller one.',
      });
    const up = await api.upload(`${S}/l4/assets`, new File([blob], 'picture.jpg', { type: 'image/jpeg' }));
    const fit = 420 / Math.max(w, hh);
    const pos = at || ctl.viewCentre();
    const o = {
      id: newId('o'),
      k: 'image',
      asset: up.asset,
      bw: Math.round(w * fit),
      bh: Math.round(hh * fit),
      x: pos[0],
      y: pos[1],
      alt: (file.name || '').slice(0, 100),
    };
    store.commit([{ t: 'add', o }], { label: 'picture' });
    ctl.setSelection([o.id]);
    ctl.setTool('select');
  };
  // The picture route needs the login header, which an <img> tag cannot send: fetch it, then show it from a local object URL.
  const blobUrls = new Map();
  ctl.resolveImage = src => {
    if (!src.startsWith('asset:') || src.length <= 6) return null;
    const have = blobUrls.get(src);
    if (have) return have.url || null;
    const rec = { url: null };
    blobUrls.set(src, rec);
    api
      .blob(`${S}/l4/assets/${src.slice(6)}`)
      .then(b => {
        rec.url = URL.createObjectURL(b);
        ctl.requestDraw();
      })
      .catch(() => blobUrls.delete(src));
    return null;
  };
  ctl.releaseImages = () => {
    for (const r of blobUrls.values()) if (r.url) URL.revokeObjectURL(r.url);
    blobUrls.clear();
  };
  void V;
  void boundsOf;
}
