// Drawing tools: pen (with pressure, stabiliser, straight-edge along a ruler, hold-to-snap into a clean shape), highlighter, eraser
// (whole object or only the part you wipe), shapes (line, arrow, box, oval, triangle, polygons, star ...) and the measuring tool.
import * as V from './lib/vec.js';
import { newId, primsOf, eraseFromStroke, hitObject, boundsOf, pick } from './lib/scene.js';
import { snapShape } from './lib/recognize.js';
import { regularPolygon } from './lib/plane.js';

export const SHAPES = [
  ['line', 'Line'],
  ['arrow', 'Arrow'],
  ['darrow', 'Double arrow'],
  ['rect', 'Box'],
  ['rrect', 'Rounded box'],
  ['ellipse', 'Oval'],
  ['circle', 'Circle'],
  ['triangle', 'Triangle'],
  ['rtriangle', 'Right triangle'],
  ['diamond', 'Diamond'],
  ['parallelogram', 'Parallelogram'],
  ['pentagon', 'Pentagon'],
  ['hexagon', 'Hexagon'],
  ['star', 'Star'],
];
// Builds the object for a shape dragged from a to b. `centre` grows from the middle; `lock` keeps it square, round or at 45 degrees.
export function shapeObject(kind, a, b, { centre = false, lock = false, style }) {
  let [x1, y1] = a,
    [x2, y2] = b;
  if (centre) {
    x1 = a[0] - (b[0] - a[0]);
    y1 = a[1] - (b[1] - a[1]);
  }
  const base = {
    color: style.color,
    w: style.w,
    ...(style.fill && style.fill !== 'none' ? { fill: style.fill } : {}),
    ...(style.dash ? { dash: style.dash } : {}),
  };
  if (lock && !['line', 'arrow', 'darrow'].includes(kind)) {
    const s = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
    x2 = x1 + Math.sign(x2 - x1 || 1) * s;
    y2 = y1 + Math.sign(y2 - y1 || 1) * s;
  }
  const box = { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
  box.x2 = box.x + box.w;
  box.y2 = box.y + box.h;
  const poly = pts => ({ k: 'poly', pts: pts.map(p => [p[0], p[1]]), closed: true, ...base });
  switch (kind) {
    case 'line':
    case 'arrow':
    case 'darrow': {
      let e = [x2, y2];
      if (lock) e = V.snapAngle([x1, y1], e, 15);
      return {
        k: 'line',
        x1,
        y1,
        x2: e[0],
        y2: e[1],
        head: kind === 'line' ? 'none' : kind === 'arrow' ? 'end' : 'both',
        color: base.color,
        w: base.w,
        ...(base.dash ? { dash: base.dash } : {}),
      };
    }
    case 'rect':
      return { k: 'rect', x1: box.x, y1: box.y, x2: box.x2, y2: box.y2, ...base };
    case 'rrect':
      return {
        k: 'rect',
        x1: box.x,
        y1: box.y,
        x2: box.x2,
        y2: box.y2,
        r: Math.min(box.w, box.h) * 0.22,
        ...base,
      };
    case 'ellipse':
      return {
        k: 'ellipse',
        cx: box.x + box.w / 2,
        cy: box.y + box.h / 2,
        rx: box.w / 2,
        ry: box.h / 2,
        ...base,
      };
    case 'circle': {
      const r = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return { k: 'ellipse', cx: a[0], cy: a[1], rx: r, ry: r, ...base };
    }
    case 'triangle':
      return poly([
        [box.x + box.w / 2, box.y],
        [box.x2, box.y2],
        [box.x, box.y2],
      ]);
    case 'rtriangle':
      return poly([
        [x1, y1],
        [x1, y2],
        [x2, y2],
      ]);
    case 'diamond':
      return poly([
        [box.x + box.w / 2, box.y],
        [box.x2, box.y + box.h / 2],
        [box.x + box.w / 2, box.y2],
        [box.x, box.y + box.h / 2],
      ]);
    case 'parallelogram':
      return poly([
        [box.x + box.w * 0.25, box.y],
        [box.x2, box.y],
        [box.x2 - box.w * 0.25, box.y2],
        [box.x, box.y2],
      ]);
    case 'pentagon':
    case 'hexagon': {
      const n = kind === 'pentagon' ? 5 : 6;
      const unit = regularPolygon(n, 1);
      const ub = V.bbox(unit);
      return poly(
        unit.map(p => [
          box.x + ((p[0] - ub.x) / (ub.w || 1)) * box.w,
          box.y + ((p[1] - ub.y) / (ub.h || 1)) * box.h,
        ]),
      );
    }
    case 'star': {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 0.4 : 1;
        const t = -Math.PI / 2 + (i * Math.PI) / 5;
        pts.push([
          box.x + box.w / 2 + (r * Math.cos(t) * box.w) / 2,
          box.y + box.h / 2 + (r * Math.sin(t) * box.h) / 2,
        ]);
      }
      return poly(pts);
    }
    default:
      return null;
  }
}

// The straight edges of rulers and set squares on the board, in world coordinates.
export function instrumentEdges(store) {
  const out = [];
  for (const o of store.objects()) {
    if (o.k !== 'ruler' && o.k !== 'setsq') continue;
    const sc = o.sc ?? 1,
      rot = o.rot || 0;
    const to = p => {
      const q = V.rotate([p[0] * sc, p[1] * sc], rot);
      return [q[0] + (o.x || 0), q[1] + (o.y || 0)];
    };
    if (o.k === 'ruler') {
      const L = (o.len || 400) / 2;
      out.push([to([-L, -22]), to([L, -22])], [to([-L, 22]), to([L, 22])]);
    } else {
      const prim = primsOf(o)[0];
      if (prim)
        for (let i = 0; i < prim.pts.length; i++)
          out.push([prim.pts[i], prim.pts[(i + 1) % prim.pts.length]]);
    }
  }
  return out;
}

export function createDrawTools(ctl) {
  const { store } = ctl;
  const style = () => ctl.style;
  const preview = list => {
    ctl.preview = list;
    ctl.requestDraw();
  };
  const tmpPrims = spec => primsOf({ ...spec, id: '_preview' });

  // ------------------------------------------------------------ pen and highlighter
  function penTool(highlighter) {
    let st = null;
    const edgeFor = p => {
      const r = 14 / ctl.view.z;
      let best = null;
      for (const [a, b] of instrumentEdges(store)) {
        const d = V.segDist(p, a, b);
        if (d.d < r && (!best || d.d < best.d)) best = { d: d.d, a, b };
      }
      return best;
    };
    return {
      cursor: 'crosshair',
      down(e, p) {
        const s = style();
        const edge = !highlighter ? edgeFor(p) : null;
        st = {
          pts: [[...p, e.pressure || 0.5]],
          last: p,
          raw: [p],
          edge,
          hold: null,
          snap: null,
          vw: e.pointerType === 'pen' && e.pressure > 0 && e.pressure !== 0.5,
          w: highlighter ? s.hlWidth : s.w,
          color: highlighter ? s.hlColor : s.color,
          t: performance.now(),
          moved: p,
        };
        ctl.holdTimer?.();
      },
      move(e, p, coalesced = []) {
        if (!st) return;
        const k = ctl.prefs?.stabiliser ?? 0.35;
        for (const q of coalesced.length ? coalesced : [p]) {
          let pt = V.stabilise(st.last, q, highlighter ? 0.2 : k);
          if (st.edge) pt = V.segDist(pt, st.edge.a, st.edge.b).q;
          if (V.dist(pt, st.pts[st.pts.length - 1]) < 0.8 / ctl.view.z) continue;
          st.last = pt;
          st.pts.push([pt[0], pt[1], e.pressure || 0.5]);
          if (st.pts.length > 4000) st.pts.splice(1, 1);
        }
        // hold still for a moment: the stroke becomes a clean shape
        clearTimeout(st.hold);
        if (!highlighter && !st.edge && ctl.prefs?.snap !== false && st.pts.length > 6)
          st.hold = setTimeout(() => {
            if (!st) return;
            const spec = snapShape(st.pts.map(p => [p[0], p[1]]));
            st.snap = spec ? { ...spec, color: st.color, w: st.w } : null;
            ctl.requestDraw();
            if (st.snap) ctl.hint?.('Let go to keep the clean shape. Keep moving to cancel.');
            preview(st.snap ? tmpPrims({ ...st.snap, id: '_s' }) : []);
          }, 520);
        if (st.snap && V.dist(p, st.pts[st.pts.length - 1]) > 8 / ctl.view.z) st.snap = null;
        if (!st.snap)
          preview(
            tmpPrims({ k: 'stroke', pts: st.pts, color: st.color, w: st.w, hl: highlighter, vw: st.vw }),
          );
      },
      up() {
        if (!st) return;
        clearTimeout(st.hold);
        const s = st;
        st = null;
        preview(null);
        ctl.hint?.('');
        if (s.snap) {
          const o = { ...s.snap, id: newId('o') };
          store.commit([{ t: 'add', o }], { label: 'shape' });
          return;
        }
        let pts = s.pts;
        if (s.edge && pts.length > 1) {
          const a = V.segDist(pts[0], s.edge.a, s.edge.b).q,
            b = V.segDist(pts[pts.length - 1], s.edge.a, s.edge.b).q;
          if (V.dist(a, b) > 2) {
            store.commit(
              [
                {
                  t: 'add',
                  o: {
                    id: newId('o'),
                    k: 'line',
                    x1: a[0],
                    y1: a[1],
                    x2: b[0],
                    y2: b[1],
                    head: 'none',
                    color: s.color,
                    w: s.w,
                  },
                },
              ],
              { label: 'ruler line' },
            );
            return;
          }
        }
        if (pts.length === 1) pts = [pts[0], [pts[0][0] + 0.01, pts[0][1], pts[0][2]]];
        // fewer points keep the board light: keep the curve within a fifth of a pixel on screen
        let simp = V.rdp(
          pts.map(p => [p[0], p[1]]),
          0.22 / ctl.view.z,
        );
        if (simp.length > 2300) simp = V.rdp(simp, 1.2 / ctl.view.z);
        let keep = simp;
        if (s.vw) {
          // keep pressure by choosing, for each kept point, the nearest original sample
          keep = simp.map(q => {
            let bi = 0,
              bd = Infinity;
            for (let i = 0; i < pts.length; i++) {
              const d = V.dist(q, pts[i]);
              if (d < bd) (bd = d), (bi = i);
            }
            return [q[0], q[1], pts[bi][2]];
          });
        }
        const o = {
          id: newId('o'),
          k: 'stroke',
          pts: keep,
          color: s.color,
          w: s.w,
          ...(highlighter ? { hl: true } : {}),
          ...(s.vw ? { vw: true } : {}),
        };
        store.commit([{ t: 'add', o }], { label: highlighter ? 'highlight' : 'pen' });
      },
      cancel() {
        st = null;
        preview(null);
      },
    };
  }

  // ------------------------------------------------------------ eraser
  function eraserTool() {
    let st = null;
    const radius = () => style().eraser / ctl.view.z;
    const ringPrim = p => [
      {
        t: 'ellipse',
        c: p,
        rx: radius(),
        ry: radius(),
        rot: 0,
        stroke: '#888',
        w: 1 / ctl.view.z,
        fill: 'rgba(120,120,120,0.12)',
      },
    ];
    return {
      cursor: 'cell',
      hover(p) {
        preview(ringPrim(p));
      },
      down(e, p) {
        st = { orig: new Map(), made: [], whole: new Set() };
        this.move(e, p);
      },
      move(e, p) {
        preview(ringPrim(p));
        if (!st) return;
        const r = radius();
        const part = style().eraseMode === 'part';
        for (const o of store.objects()) {
          if (!store.may(o)) continue;
          const b = boundsOf(o);
          if (p[0] < b.x - r || p[0] > b.x2 + r || p[1] < b.y - r || p[1] > b.y2 + r) continue;
          if (st.made.some(m => m.id === o.id)) {
            // a piece made earlier in this same wipe: cut from it again
            const res = eraseFromStroke(
              o.pts.map(q => [q[0], q[1]]),
              p,
              r,
            );
            if (!res.touched) continue;
            delete store.st.scene.map[o.id];
            store.st.scene.order = store.st.scene.order.filter(x => x !== o.id);
            st.made = st.made.filter(m => m.id !== o.id);
            for (const piece of res.pieces) {
              const n = { ...o, id: newId('o'), pts: piece };
              st.made.push(n);
              store.st.scene.map[n.id] = n;
              store.st.scene.order.push(n.id);
            }
          } else if (part && o.k === 'stroke' && !o.vw) {
            const res = eraseFromStroke(
              o.pts.map(q => [q[0], q[1]]),
              p,
              r,
            );
            if (!res.touched) continue;
            st.orig.set(o.id, o);
            delete store.st.scene.map[o.id];
            store.st.scene.order = store.st.scene.order.filter(x => x !== o.id);
            for (const piece of res.pieces) {
              const n = { ...o, id: newId('o'), pts: piece };
              st.made.push(n);
              store.st.scene.map[n.id] = n;
              store.st.scene.order.push(n.id);
            }
          } else if (!st.whole.has(o.id) && hitObject(o, p, r)) {
            st.whole.add(o.id);
            delete store.st.scene.map[o.id];
            store.st.scene.order = store.st.scene.order.filter(x => x !== o.id);
            st.orig.set(o.id, o);
          }
        }
        ctl.requestDraw();
      },
      up() {
        if (!st) return;
        const s = st;
        st = null;
        preview(null);
        // put the picture back as it was, then make the change the proper (undoable, shared) way
        for (const m of s.made) {
          delete store.st.scene.map[m.id];
          store.st.scene.order = store.st.scene.order.filter(x => x !== m.id);
        }
        const order = store.st.scene.order;
        for (const o of s.orig.values()) {
          store.st.scene.map[o.id] = o;
          if (!order.includes(o.id)) order.push(o.id);
        }
        const ids = [...s.orig.keys()];
        if (!ids.length) return;
        store.commit([{ t: 'del', ids }, ...s.made.map(o => ({ t: 'add', o }))], { label: 'erase' });
      },
      cancel() {
        st = null;
        preview(null);
      },
      leave() {
        preview(null);
      },
    };
  }

  // ------------------------------------------------------------ shapes
  function shapeTool() {
    let st = null;
    return {
      cursor: 'crosshair',
      down(e, p) {
        const s = ctl.snap(p, { alt: e.altKey });
        st = { a: s.p };
      },
      move(e, p) {
        if (!st) return;
        const s = ctl.snap(p, { alt: e.altKey });
        ctl.guides = s.guides;
        const spec = shapeObject(style().shape, st.a, s.p, {
          centre: e.altKey,
          lock: e.shiftKey,
          style: style(),
        });
        st.spec = spec;
        preview(spec ? tmpPrims({ ...spec, id: '_s' }) : []);
        // live size read-out in the board's units so a teacher can draw to a length
        if (spec?.k === 'line')
          ctl.hint?.(
            `${V.fmt(Math.hypot(spec.x2 - spec.x1, spec.y2 - spec.y1) / store.st.meta.scale.ppu, 1)} ${store.st.meta.scale.unit}`,
          );
      },
      up() {
        if (!st) return;
        const s = st;
        st = null;
        preview(null);
        ctl.guides = [];
        ctl.hint?.('');
        const spec = s.spec;
        if (!spec) return;
        const tiny =
          spec.k === 'line' ? Math.hypot(spec.x2 - spec.x1, spec.y2 - spec.y1) < 4 : boundsOfSpec(spec) < 4;
        if (tiny) return;
        const o = { ...spec, id: newId('o') };
        store.commit([{ t: 'add', o }], { label: 'shape' });
        if (ctl.prefs?.selectAfter) ctl.setSelection([o.id]);
      },
      cancel() {
        st = null;
        preview(null);
      },
    };
  }
  const boundsOfSpec = spec => {
    const b = boundsOf({ ...spec, id: '_b' });
    return Math.max(b.w, b.h);
  };

  // ------------------------------------------------------------ measure: drag to read length and angle in the board's units
  function measureTool() {
    let st = null;
    return {
      cursor: 'crosshair',
      down(e, p) {
        st = { a: ctl.snap(p, { alt: e.altKey }).p };
      },
      move(e, p) {
        if (!st) return;
        let b = ctl.snap(p, { alt: e.altKey }).p;
        if (e.shiftKey) b = V.snapAngle(st.a, b, 15);
        const { ppu, unit } = store.st.meta.scale;
        const len = V.dist(st.a, b) / ppu;
        const ang = -V.toDeg(V.angleOf(st.a, b));
        const mid = V.mid(st.a, b);
        preview([
          {
            t: 'path',
            pts: [st.a, b],
            stroke: '#e08a00',
            w: 2 / ctl.view.z,
            dash: [6 / ctl.view.z, 4 / ctl.view.z],
          },
          {
            t: 'ellipse',
            c: st.a,
            rx: 4 / ctl.view.z,
            ry: 4 / ctl.view.z,
            rot: 0,
            fill: '#e08a00',
            stroke: null,
            w: 0,
          },
          {
            t: 'ellipse',
            c: b,
            rx: 4 / ctl.view.z,
            ry: 4 / ctl.view.z,
            rot: 0,
            fill: '#e08a00',
            stroke: null,
            w: 0,
          },
          {
            t: 'text',
            p: [mid[0], mid[1] - 10 / ctl.view.z],
            s: `${V.fmt(len, 2)} ${unit}   ${V.fmt(((ang % 360) + 360) % 360, 1)}°`,
            size: 15 / ctl.view.z,
            color: '#9a5c00',
            font: 'sans',
            bold: true,
            anchor: 'middle',
            rot: 0,
            halo: '#ffffff',
          },
        ]);
        st.b = b;
      },
      up() {
        // the reading stays until the next touch; Enter or the "Keep" button turns it into a dimension line on the board
        if (st?.b) ctl.lastMeasure = { a: st.a, b: st.b };
        st = null;
      },
      cancel() {
        st = null;
        preview(null);
      },
    };
  }

  // ------------------------------------------------------------ dimension line tool: click-drag a measured, labelled dimension onto the drawing
  function dimTool() {
    let st = null;
    return {
      cursor: 'crosshair',
      down(e, p) {
        st = { a: ctl.snap(p, { alt: e.altKey }).p };
      },
      move(e, p) {
        if (!st) return;
        let b = ctl.snap(p, { alt: e.altKey }).p;
        if (e.shiftKey) b = V.snapAngle(st.a, b, 15);
        st.b = b;
        const { ppu, unit } = store.st.meta.scale;
        preview(
          tmpPrims({ k: 'dim', x1: st.a[0], y1: st.a[1], x2: b[0], y2: b[1], scale: ppu, unit, off: 26 }),
        );
      },
      up() {
        if (!st?.b || V.dist(st.a, st.b) < 8) {
          st = null;
          preview(null);
          return;
        }
        const { ppu, unit } = store.st.meta.scale;
        const o = {
          id: newId('o'),
          k: 'dim',
          x1: st.a[0],
          y1: st.a[1],
          x2: st.b[0],
          y2: st.b[1],
          scale: ppu,
          unit,
          off: 26,
        };
        st = null;
        preview(null);
        store.commit([{ t: 'add', o }], { label: 'dimension' });
      },
      cancel() {
        st = null;
        preview(null);
      },
    };
  }
  ctl.tools.pen = penTool(false);
  ctl.tools.highlighter = penTool(true);
  ctl.tools.eraser = eraserTool();
  ctl.tools.shape = shapeTool();
  ctl.tools.measure = measureTool();
  ctl.tools.dim = dimTool();
  void pick;
}
