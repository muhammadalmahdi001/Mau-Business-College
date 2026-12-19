// Selecting and arranging: click, shift-click, marquee, lasso; move, resize, rotate with snapping; copy, paste, duplicate, group,
// lock, order, align, distribute, nudge, tidy hand-drawn shapes. Changes made while dragging are shown live and committed as one
// undoable step when the pointer is released.
import * as V from './lib/vec.js';
import {
  pick,
  pickInBox,
  pickInLasso,
  expandGroups,
  boundsOf,
  boundsOfMany,
  transformObject,
  moveObject,
  alignObjects,
  distributeObjects,
  newId,
  primsOf,
} from './lib/scene.js';
import { snapShape } from './lib/recognize.js';

export function createSelection(ctl) {
  const { store } = ctl;
  ctl.selection = new Set();
  let clip = null;
  ctl.selectedObjects = () => [...ctl.selection].map(id => store.get(id)).filter(Boolean);
  ctl.setSelection = (ids, { silent = false } = {}) => {
    ctl.selection = new Set(ids);
    if (!silent) ctl.emit('selection');
    ctl.requestDraw();
  };
  ctl.selectionBox = () => boundsOfMany(ctl.selectedObjects());
  ctl.showHandles = () =>
    ctl.tool === 'select' && ctl.selection.size > 0 && ctl.selectedObjects().every(o => store.may(o));
  store.subscribe(() => {
    let changed = false;
    for (const id of [...ctl.selection]) if (!store.get(id)) ctl.selection.delete(id), (changed = true);
    if (changed) ctl.emit('selection');
  });

  // ---- snapping: grid, other objects' edges and corners, angles
  const snapPoints = (exclude, near, r) => {
    const out = [];
    for (const o of store.objects()) {
      if (exclude.has(o.id)) continue;
      const b = boundsOf(o);
      if (b.x2 < near[0] - r || b.x > near[0] + r || b.y2 < near[1] - r || b.y > near[1] + r) continue;
      out.push([b.x, b.y], [b.x2, b.y], [b.x, b.y2], [b.x2, b.y2], V.boxCentre(b));
      for (const m of primsOf(o)) if (m.t === 'path' && m.pts.length < 40) out.push(...m.pts);
      for (const m of primsOf(o)) if (m.t === 'ellipse') out.push(m.c);
    }
    return out;
  };
  // Snaps a point; returns { p, guides } where guides are segments to draw as alignment hints.
  ctl.snap = (p, { exclude = new Set(), grid = true, objects = true, alt = false } = {}) => {
    if (alt) return { p, guides: [] };
    const r = 8 / ctl.view.z;
    let q = p.slice();
    const guides = [];
    if (objects) {
      const near = V.nearestPoint(p, snapPoints(exclude, p, r), r);
      if (near)
        return {
          p: near.slice(0, 2),
          guides: [
            [
              [near[0] - 10 / ctl.view.z, near[1]],
              [near[0] + 10 / ctl.view.z, near[1]],
            ],
            [
              [near[0], near[1] - 10 / ctl.view.z],
              [near[0], near[1] + 10 / ctl.view.z],
            ],
          ],
        };
    }
    const step = ctl.snapStep();
    if (grid && step > 0) q = [V.snapTo(q[0], step), V.snapTo(q[1], step)];
    return { p: q, guides };
  };
  ctl.snapStep = () => ctl.prefs?.grid || store.st.meta.snap || 0;

  // ---- hit tests
  const handleAt = p => {
    const box = ctl.selectionBox();
    if (!box || !ctl.showHandles()) return null;
    const r = 10 / ctl.view.z;
    for (const hd of ctl.handles(box)) if (V.dist(hd.p, p) <= r) return hd.id;
    return null;
  };
  ctl.handleAt = handleAt;

  // ---- live transform: objects are replaced in the local scene while dragging, and put back before the commit
  let live = null;
  function beginLive(objs, kind, p0, extra = {}) {
    live = {
      kind,
      objs: objs.map(o => ({ ...o })),
      p0,
      box: boundsOfMany(objs),
      last: null,
      dup: !!extra.dup,
      handle: extra.handle,
      sent: 0,
    };
  }
  function applyLive(M) {
    live.last = M;
    for (const o of live.objs) store.st.scene.map[o.id] = transformObject(o, M);
    ctl.requestDraw();
  }
  function endLive(commit) {
    if (!live) return;
    const L = live;
    live = null;
    for (const o of L.objs) if (!L.dup) store.st.scene.map[o.id] = o;
    ctl.ghosts.clear();
    if (!commit || !L.last) {
      if (L.dup) for (const o of L.objs) delete store.st.scene.map[o.id];
      ctl.requestDraw();
      return;
    }
    const ops = [];
    if (L.dup) {
      const gmap = new Map();
      const copies = L.objs.map(o => {
        const c = transformObject(
          {
            ...o,
            id: newId('o'),
            g: o.g ? gmap.get(o.g) || (gmap.set(o.g, newId('g')), gmap.get(o.g)) : undefined,
          },
          L.last,
        );
        return c;
      });
      ctl.setSelection(
        copies.map(c => c.id),
        { silent: true },
      );
      ops.push(...copies.map(c => ({ t: 'add', o: c })));
    } else ops.push(...L.objs.map(o => ({ t: 'rep', o: transformObject(o, L.last) })));
    // the live copy was only a picture: remove it before the real commit so ids do not clash
    if (L.dup) for (const o of L.objs) delete store.st.scene.map[o.id];
    store.commit(ops, { label: L.dup ? 'duplicate' : L.kind });
    ctl.emit('selection');
  }
  const sendDrag = (M, end) => {
    if (!live || !ctl.c.isStaff) return;
    const now = performance.now();
    if (!end && now - live.sent < 90) return;
    live.sent = now;
    const c = V.boxCentre(live.box);
    const t = V.applyM(M, c);
    ctl.c.api
      .post(`/api/v1/sessions/${ctl.c.sid}/l4/live`, {
        type: 'drag',
        page: store.st.page,
        ids: live.objs.map(o => o.id),
        dx: t[0] - c[0],
        dy: t[1] - c[1],
        rot: Math.atan2(M[1], M[0]),
        sc: Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])),
        end: !!end,
      })
      .catch(() => {});
  };

  // ---- the select tool
  let mode = null;
  const selectTool = {
    cursor: 'default',
    down(e, p) {
      const h = handleAt(p);
      if (h) {
        const objs = ctl.selectedObjects();
        beginLive(objs, h === 'rot' ? 'rotate' : 'resize', p, { handle: h });
        mode = h === 'rot' ? 'rotate' : 'resize';
        return;
      }
      const hit = pick(store.st.scene, p, 7 / ctl.view.z, false);
      if (hit) {
        const objs = expandGroups(store.st.scene, [hit]);
        if (e.shiftKey) {
          const set = new Set(ctl.selection);
          const all = objs.map(o => o.id);
          if (all.every(id => set.has(id))) all.forEach(id => set.delete(id));
          else all.forEach(id => set.add(id));
          ctl.setSelection(set);
          return;
        }
        if (!ctl.selection.has(hit.id)) ctl.setSelection(objs.map(o => o.id));
        const mine = ctl.selectedObjects().filter(o => store.may(o));
        if (!mine.length) return;
        beginLive(mine, 'move', p, { dup: e.altKey });
        mode = 'move';
        if (e.altKey) for (const o of live.objs) store.st.scene.map[o.id] = o;
        return;
      }
      if (!e.shiftKey) ctl.setSelection([]);
      mode = 'marquee';
      ctl.marquee = {
        x: p[0],
        y: p[1],
        w: 0,
        h: 0,
        x0: p[0],
        y0: p[1],
        poly: ctl.tool === 'lasso' ? [p] : null,
      };
    },
    move(e, p) {
      if (!mode) return;
      if (mode === 'marquee') {
        const m = ctl.marquee;
        if (m.poly) m.poly.push(p);
        else
          Object.assign(m, {
            x: Math.min(m.x0, p[0]),
            y: Math.min(m.y0, p[1]),
            w: Math.abs(p[0] - m.x0),
            h: Math.abs(p[1] - m.y0),
          });
        ctl.requestDraw();
        return;
      }
      if (!live) return;
      if (mode === 'move') {
        let dx = p[0] - live.p0[0],
          dy = p[1] - live.p0[1];
        if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
        // snap the moving box's corners and centre to other objects, or its top-left to the grid
        const ex = new Set(live.objs.map(o => o.id));
        const cand = [
          [live.box.x + dx, live.box.y + dy],
          [live.box.x2 + dx, live.box.y2 + dy],
          [live.box.x + live.box.w / 2 + dx, live.box.y + live.box.h / 2 + dy],
        ];
        let best = null;
        if (!e.altKey) {
          for (const c of cand) {
            const s = ctl.snap(c, { exclude: ex, grid: false });
            const d = V.dist(s.p, c);
            if (s.p[0] !== c[0] || s.p[1] !== c[1])
              if (!best || d < best.d) best = { d, off: V.sub(s.p, c), guides: s.guides };
          }
        }
        if (best) {
          dx += best.off[0];
          dy += best.off[1];
          ctl.guides = best.guides;
        } else {
          ctl.guides = [];
          const step = ctl.snapStep();
          if (step > 0 && !e.altKey) {
            dx = V.snapTo(live.box.x + dx, step) - live.box.x;
            dy = V.snapTo(live.box.y + dy, step) - live.box.y;
          }
        }
        applyLive(V.moveM(dx, dy));
        sendDrag(V.moveM(dx, dy));
      } else if (mode === 'rotate') {
        const c = V.boxCentre(live.box);
        let a = Math.atan2(p[1] - c[1], p[0] - c[0]) - Math.atan2(live.p0[1] - c[1], live.p0[0] - c[0]);
        if (e.shiftKey || true) {
          const step = V.toRad(e.shiftKey ? 45 : 5);
          a = Math.round(a / step) * step; // rotation clicks to whole degrees so a teacher can square things up easily
        }
        applyLive(V.rotM(a, c));
        sendDrag(V.rotM(a, c));
      } else if (mode === 'resize') {
        const b = live.box,
          hd = live.handle;
        const anchor = {
          nw: [b.x2, b.y2],
          ne: [b.x, b.y2],
          se: [b.x, b.y],
          sw: [b.x2, b.y],
          n: [b.x + b.w / 2, b.y2],
          s: [b.x + b.w / 2, b.y],
          e: [b.x, b.y + b.h / 2],
          w: [b.x2, b.y + b.h / 2],
        }[hd];
        const ctr = {
          nw: [b.x, b.y],
          ne: [b.x2, b.y],
          se: [b.x2, b.y2],
          sw: [b.x, b.y2],
          n: [b.x + b.w / 2, b.y],
          s: [b.x + b.w / 2, b.y2],
          e: [b.x2, b.y + b.h / 2],
          w: [b.x, b.y + b.h / 2],
        }[hd];
        let sx = Math.abs(ctr[0] - anchor[0]) < 1e-6 ? 1 : (p[0] - anchor[0]) / (ctr[0] - anchor[0]);
        let sy = Math.abs(ctr[1] - anchor[1]) < 1e-6 ? 1 : (p[1] - anchor[1]) / (ctr[1] - anchor[1]);
        // generated objects (diagrams, graphs, pictures) keep their proportions; so does shift
        const placedOnly = live.objs.every(
          o => !['stroke', 'line', 'rect', 'ellipse', 'poly', 'text'].includes(o.k),
        );
        if (
          placedOnly ||
          e.shiftKey ||
          (['nw', 'ne', 'se', 'sw'].includes(hd) && live.objs.some(o => o.k === 'text'))
        ) {
          const s =
            hd === 'n' || hd === 's'
              ? sy
              : hd === 'e' || hd === 'w'
                ? sx
                : Math.abs(sx) > Math.abs(sy)
                  ? sx
                  : sy;
          sx = sy = s;
        }
        sx = V.clamp(sx, 0.05, 40);
        sy = V.clamp(sy, 0.05, 40);
        applyLive(V.scaleM(sx, sy, anchor));
      }
    },
    up(e, p) {
      if (mode === 'marquee') {
        const m = ctl.marquee;
        ctl.marquee = null;
        let picked = [];
        if (m.poly && m.poly.length > 4) picked = pickInLasso(store.st.scene, m.poly);
        else if (!m.poly && (m.w > 3 || m.h > 3))
          picked = pickInBox(
            store.st.scene,
            { x: m.x, y: m.y, x2: m.x + m.w, y2: m.y + m.h, w: m.w, h: m.h },
            { mode: 'inside' },
          );
        if (picked.length) {
          const base = e.shiftKey ? [...ctl.selection] : [];
          ctl.setSelection([...base, ...expandGroups(store.st.scene, picked).map(o => o.id)]);
        }
        ctl.requestDraw();
      } else if (live) {
        sendDrag(live.last || V.IDENT, true);
        endLive(true);
        ctl.guides = [];
      }
      mode = null;
    },
    cancel() {
      if (live) endLive(false);
      ctl.marquee = null;
      ctl.guides = [];
      mode = null;
    },
    dbl(e, p) {
      const hit = pick(store.st.scene, p, 7 / ctl.view.z);
      if (hit) ctl.emit('edit', hit);
    },
  };
  ctl.tools.select = selectTool;
  ctl.tools.lasso = { ...selectTool, cursor: 'crosshair' };

  // ---- actions on the selection
  const mineSel = () => ctl.selectedObjects().filter(o => store.may(o));
  ctl.act = {
    delete() {
      const ids = mineSel().map(o => o.id);
      if (!ids.length) return;
      store.commit([{ t: 'del', ids }], { label: 'delete' });
      ctl.setSelection([]);
    },
    duplicate(dx = 24, dy = 24) {
      const objs = mineSel();
      if (!objs.length) return;
      const gmap = new Map();
      const copies = objs.map(o =>
        moveObject(
          {
            ...o,
            id: newId('o'),
            by: undefined,
            lock: undefined,
            g: o.g ? gmap.get(o.g) || (gmap.set(o.g, newId('g')), gmap.get(o.g)) : undefined,
          },
          dx,
          dy,
        ),
      );
      store.commit(
        copies.map(o => ({ t: 'add', o })),
        { label: 'duplicate' },
      );
      ctl.setSelection(copies.map(c => c.id));
    },
    copy() {
      const objs = ctl.selectedObjects();
      if (!objs.length) return false;
      clip = objs.map(o => ({ ...o }));
      ctl.emit('clip');
      return true;
    },
    cut() {
      if (this.copy()) this.delete();
    },
    paste(at) {
      if (!clip?.length) return;
      const b = boundsOfMany(clip);
      const target = at || ctl.viewCentre();
      const dx = target[0] - (b.x + b.w / 2),
        dy = target[1] - (b.y + b.h / 2);
      const gmap = new Map();
      const copies = clip.map(o =>
        moveObject(
          {
            ...o,
            id: newId('o'),
            by: undefined,
            lock: undefined,
            state: undefined,
            g: o.g ? gmap.get(o.g) || (gmap.set(o.g, newId('g')), gmap.get(o.g)) : undefined,
          },
          dx,
          dy,
        ),
      );
      store.commit(
        copies.map(o => ({ t: 'add', o })),
        { label: 'paste' },
      );
      ctl.setSelection(copies.map(c => c.id));
    },
    group() {
      const objs = mineSel();
      if (objs.length < 2) return;
      const g = newId('g');
      store.commit(
        objs.map(o => ({ t: 'upd', id: o.id, p: { g } })),
        { label: 'group' },
      );
    },
    ungroup() {
      const objs = mineSel().filter(o => o.g);
      if (!objs.length) return;
      store.commit(
        objs.map(o => ({ t: 'upd', id: o.id, p: { g: null } })),
        { label: 'ungroup' },
      );
    },
    lock(on) {
      if (!ctl.c.isStaff) return;
      const objs = ctl.selectedObjects();
      store.commit(
        objs.map(o => ({ t: 'upd', id: o.id, p: { lock: on ? true : null } })),
        { label: 'lock' },
      );
    },
    order(to) {
      const ids = mineSel().map(o => o.id);
      if (ids.length) store.commit([{ t: 'z', ids, to }], { label: 'order', record: false });
    },
    align(how) {
      const objs = mineSel();
      if (objs.length < 2) return;
      const out = alignObjects(objs, how);
      store.commit(
        out.map(o => ({ t: 'rep', o })),
        { label: 'align' },
      );
    },
    distribute(axis) {
      const objs = mineSel();
      if (objs.length < 3) return;
      store.commit(
        distributeObjects(objs, axis).map(o => ({ t: 'rep', o })),
        { label: 'distribute' },
      );
    },
    nudge(dx, dy) {
      const objs = mineSel();
      if (!objs.length) return;
      store.commit(
        objs.map(o => ({ t: 'rep', o: moveObject(o, dx, dy) })),
        { label: 'nudge' },
      );
    },
    // apply a style to everything selected (colour, thickness, fill, dash, text size)
    style(patch) {
      const objs = mineSel();
      const ops = [];
      for (const o of objs) {
        const p = {};
        for (const [k, v] of Object.entries(patch)) {
          if (
            k === 'color' &&
            [
              'stroke',
              'line',
              'rect',
              'ellipse',
              'poly',
              'text',
              'eq',
              'symbol',
              'solid',
              'plane',
              'dim',
              'chart',
              'table',
              'code',
              'mind',
            ].includes(o.k)
          )
            p.color = v;
          else if (
            k === 'fill' &&
            ['rect', 'ellipse', 'poly', 'solid', 'plane', 'sticky', 'mind', 'table'].includes(o.k)
          )
            p.fill = v;
          else if (
            k === 'w' &&
            ['stroke', 'line', 'rect', 'ellipse', 'poly', 'solid', 'plane', 'symbol'].includes(o.k)
          )
            p.w = v;
          else if (k === 'dash' && ['stroke', 'line', 'rect', 'ellipse', 'poly'].includes(o.k))
            p.dash = v || null;
          else if (k === 'size' && ['text', 'eq', 'sticky', 'code', 'table', 'mind'].includes(o.k))
            p.size = v;
          else if (k === 'head' && o.k === 'line') p.head = v;
        }
        if (Object.keys(p).length) ops.push({ t: 'upd', id: o.id, p });
      }
      if (ops.length) store.commit(ops, { label: 'style' });
    },
    textStyle(patch) {
      const ops = mineSel()
        .filter(o => o.k === 'text')
        .map(o => {
          const p = {};
          for (const [k, v] of Object.entries(patch))
            p[k] =
              v === 'toggle'
                ? o[k]
                  ? null
                  : true
                : v === 'bigger'
                  ? Math.min(400, Math.round((o.size || 22) * 1.15))
                  : v === 'smaller'
                    ? Math.max(6, Math.round((o.size || 22) / 1.15))
                    : v;
          return { t: 'upd', id: o.id, p };
        });
      if (ops.length) store.commit(ops, { label: 'text style' });
    },
    // hand-drawn strokes become clean shapes (only where a shape is clearly recognised)
    tidy() {
      const objs = mineSel().filter(o => o.k === 'stroke' && !o.hl);
      const ops = [];
      const made = [];
      for (const o of objs) {
        const spec = snapShape(o.pts);
        if (!spec) continue;
        const n = { ...spec, id: newId('o'), color: o.color, w: o.w, ...(o.fill ? { fill: o.fill } : {}) };
        ops.push({ t: 'del', ids: [o.id] }, { t: 'add', o: n });
        made.push(n.id);
      }
      if (!ops.length) return 0;
      store.commit(ops, { label: 'tidy' });
      ctl.setSelection(made);
      return made.length;
    },
  };
  ctl.endLive = endLive;
}
