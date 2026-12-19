// "Make it accurate" and the diagram gallery. The teacher either sketches a figure and presses the tool, or opens the gallery;
// either way a small panel asks for the real measurements (starting from the proportions of the sketch), shows the exact drawing live,
// the volume or area with its working, and highlights on the board which edge a field belongs to. Pressing Draw puts the exact drawing
// where the sketch was (the server draws and stores it from the same geometry).
import * as V from './lib/vec.js';
import { SOLIDS, SOLID_IDS, checkDims, drawSolid, solidMeasures, threeViews, VIEWS } from './lib/solids.js';
import { PLANES, PLANE_IDS, checkPlane, drawPlane, planeMeasures, TRI_MODES } from './lib/plane.js';
import { boundsOfMany } from './lib/scene.js';
import { paintPrim } from './paint.js';
import { h } from '../../core/dom.js';
import { panel, field, numInput, select, textBtn, note } from './ui.js';
import { lt } from '../../learn/i18n.js';

const UNITS = ['cm', 'mm', 'm', 'in', 'ft', 'km'];
const ROLE_OF = {
  cuboid: { l: 'l', w: 'w', h: 'h' },
  cube: { a: 'a' },
  prism: { a: 'a', h: 'h' },
  triprism: { h: 'h' },
  pyramid: { l: 'a', w: 'a' },
  spyramid: { a: 'a' },
  tetra: {},
};
const ROLE_COLOUR = { l: '#e08a00', w: '#7a3fc0', h: '#1e8a4a', a: '#e08a00', base: '#e08a00' };

// A small picture of a shape for the gallery.
function thumb(kind, shape, size = 56) {
  const cv = h('canvas', { width: size * 2, height: size * 2, class: 'bd-thumb', 'aria-hidden': 'true' });
  const g = cv.getContext('2d');
  g.scale(2, 2);
  try {
    const def = (kind === 'solid' ? SOLIDS : PLANES)[shape];
    const dims = {};
    if (kind === 'solid') def.params.forEach(p => (dims[p.key] = p.def));
    else if (def.params) def.params.forEach(p => (dims[p.key] = p.def));
    else Object.assign(dims, { mode: 'SSS', a: 5, b: 4, c: 3 });
    const r =
      kind === 'solid'
        ? drawSolid(shape, dims, { labels: false, target: size - 14, w: 1.6 })
        : drawPlane(shape, dims, { labels: false, marks: false, target: size - 14, w: 1.6 });
    g.translate(size / 2 - (r.box.x + r.box.w / 2), size / 2 - (r.box.y + r.box.h / 2));
    for (const m of r.prims) if (m.t !== 'text') paintPrim(g, m);
  } catch {
    /* a thumbnail that cannot be drawn is just empty */
  }
  return cv;
}

export function openDiagram(ctl, opts = {}) {
  const { store } = ctl;
  const st = {
    kind: opts.kind || 'solid',
    shape: opts.shape || 'cuboid',
    dims: {},
    unit: store.st.meta.scale.unit === 'px' ? 'cm' : store.st.meta.scale.unit === 'mm' ? 'cm' : 'cm',
    view: 'oblique',
    labels: true,
    hidden: true,
    marks: true,
    working: false,
    keepSketch: false,
    candidates: opts.candidates || [],
    replace: opts.replace || [],
    fit: opts.box
      ? { w: opts.box.w, h: opts.box.h, cx: opts.box.x + opts.box.w / 2, cy: opts.box.y + opts.box.h / 2 }
      : null,
    focus: null,
  };
  const pickCand = c => {
    st.kind = c.kind;
    st.shape = c.shape;
    st.dims = { ...c.dims };
    st.roles = c.roles || null;
    st.note = c.note || '';
    if (c.kind === 'solid' && !st.fit) st.view = 'oblique';
  };
  if (st.candidates.length) pickCand(st.candidates[0]);
  else resetDims();
  if (opts.dims) {
    st.dims = { ...opts.dims };
    st.view = opts.view || st.view;
    st.unit = opts.unit || st.unit;
    st.labels = opts.labels !== false;
  }
  function resetDims() {
    st.dims = {};
    const def = (st.kind === 'solid' ? SOLIDS : PLANES)[st.shape];
    if (def.tri) Object.assign(st.dims, { mode: 'SSS', a: 5, b: 4, c: 3 });
    else def.params.forEach(p => (st.dims[p.key] = p.def));
  }

  const P = panel(ctl, {
    id: 'diagram',
    title: st.fit ? 'Make it accurate' : 'Diagrams',
    wide: true,
    onClose: () => clearHighlight(),
  });
  const body = P.body;
  const clearHighlight = () => {
    ctl.highlight = null;
    ctl.requestDraw();
  };
  const preview = h('canvas', {
    class: 'bd-prev',
    width: 520,
    height: 340,
    'aria-label': 'Preview of the exact drawing',
  });
  const msg = h('div', { class: 'bd-msg', role: 'status', 'aria-live': 'polite' });
  const measures = h('div', { class: 'bd-measures' });
  const fieldsBox = h('div', { class: 'bd-fields' });
  const chips = h('div', { class: 'bd-chips' });
  const gallery = h('div', { class: 'bd-gallery' });
  const optsBox = h('div', { class: 'bd-opts' });
  const drawBtn = textBtn('Draw it on the board', () => commit(), { kind: 'primary' });

  const def = () => (st.kind === 'solid' ? SOLIDS : PLANES)[st.shape];
  function evalNow() {
    try {
      if (st.kind === 'solid') {
        const c = checkDims(st.shape, st.dims);
        if (!c.ok) return { error: c.error };
        return { dims: c.dims, rows: solidMeasures(st.shape, c.dims, st.unit) };
      }
      const c = checkPlane(st.shape, st.dims);
      if (!c.ok) return { error: c.error };
      return { dims: c.dims, rows: planeMeasures(st.shape, c.dims, st.unit), solved: c.solved, note: c.note };
    } catch (e) {
      return { error: e.message };
    }
  }
  function renderPreview(ev) {
    const g = preview.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, preview.width, preview.height);
    if (ev.error) return;
    try {
      let prims, box;
      if (st.kind === 'solid' && st.view === 'three') {
        const tv = threeViews(st.shape, ev.dims, { unit: st.unit, ppu: 14 });
        prims = tv.prims;
        const pts = prims.flatMap(m => m.pts || (m.c ? [m.c] : m.p ? [m.p] : []));
        box = V.bbox(pts);
      } else {
        const r =
          st.kind === 'solid'
            ? drawSolid(st.shape, ev.dims, {
                view: st.view,
                labels: st.labels,
                hidden: st.hidden,
                unit: st.unit,
                target: 230,
              })
            : drawPlane(st.shape, ev.dims, {
                labels: st.labels,
                marks: st.marks,
                unit: st.unit,
                target: 230,
              });
        prims = r.prims;
        box = r.box;
      }
      const k = Math.min(
        1,
        (preview.width - 60) / Math.max(box.w, 1),
        (preview.height - 60) / Math.max(box.h, 1),
      );
      g.translate(preview.width / 2, preview.height / 2);
      g.scale(k, k);
      g.translate(-(box.x + box.w / 2), -(box.y + box.h / 2));
      for (const m of prims) paintPrim(g, m);
    } catch (e) {
      g.fillStyle = '#b3261e';
      g.fillText(e.message, 12, 24);
    }
  }
  function renderMeasures(ev) {
    measures.replaceChildren();
    if (ev.error || !ev.rows) return;
    const t = h(
      'table',
      { class: 'bd-mt' },
      h(
        'tbody',
        {},
        ev.rows.map(r =>
          h(
            'tr',
            {},
            h('th', { scope: 'row' }, r.label),
            h('td', { class: 'w' }, r.working),
            h('td', { class: 'v' }, `${V.fmt(r.value, 2)} ${r.unit}`),
          ),
        ),
      ),
    );
    measures.append(t);
  }
  function highlightFor(key) {
    ctl.highlight = null;
    if (!st.roles || !key) return ctl.requestDraw();
    const map = ROLE_OF[st.shape] || {};
    const roleKey = map[key];
    let segs = [];
    if (st.shape === 'cube' || (roleKey === 'a' && st.roles.a)) segs = st.roles.a || [];
    else if (roleKey && st.roles[roleKey]) segs = st.roles[roleKey];
    if (st.shape === 'pyramid' && st.roles.a) segs = st.roles.a;
    ctl.highlight = segs;
    ctl.highlightColor = ROLE_COLOUR[roleKey] || '#e08a00';
    ctl.requestDraw();
  }
  function renderFields() {
    fieldsBox.replaceChildren();
    const d = def();
    if (d.tri) {
      fieldsBox.append(
        field(
          'What do you know about the triangle?',
          select(
            Object.entries(TRI_MODES).map(([k, v]) => [k, v.name]),
            st.dims.mode || 'SSS',
            v => {
              st.dims = { mode: v };
              for (const p of TRI_MODES[v].params) st.dims[p.key] = p.def;
              refresh(true);
            },
          ),
        ),
      );
      for (const p of TRI_MODES[st.dims.mode || 'SSS'].params) fieldsBox.append(dimField(p));
    } else for (const p of d.params) fieldsBox.append(dimField(p));
  }
  function dimField(p) {
    const inp = numInput(st.dims[p.key] ?? p.def, {
      min: p.min,
      max: p.max,
      onInput: i => ((st.dims[p.key] = i.value === '' ? NaN : Number(i.value)), refresh(false)),
    });
    inp.addEventListener('focus', () => highlightFor(p.key));
    inp.addEventListener('blur', () => highlightFor(null));
    const unitHint = /°/.test(p.label) ? '' : st.unit;
    const f = field(p.label + (unitHint && !/number of|sides/i.test(p.label) ? ` (${unitHint})` : ''), inp);
    return f;
  }
  function renderOptions() {
    optsBox.replaceChildren();
    optsBox.append(
      field(
        'Units',
        select(
          UNITS.map(u => [u, u]),
          st.unit,
          v => ((st.unit = v), refresh(true)),
        ),
      ),
    );
    if (st.kind === 'solid')
      optsBox.append(
        field(
          'How to draw it',
          select(
            Object.entries(VIEWS)
              .map(([k, v]) => [k, v.name])
              .concat([['three', 'Three views (elevation, plan, end view)']]),
            st.view,
            v => ((st.view = v), refresh(false)),
          ),
        ),
      );
    const cb = (label, key) => {
      const i = h('input', { type: 'checkbox', checked: !!st[key] });
      i.addEventListener('change', () => ((st[key] = i.checked), refresh(false)));
      return h('label', { class: 'bd-check' }, i, h('span', {}, lt(label)));
    };
    optsBox.append(
      h(
        'div',
        { class: 'bd-checks' },
        cb('Write the measurements on it', 'labels'),
        st.kind === 'solid'
          ? cb('Show hidden edges dashed', 'hidden')
          : cb('Show right-angle and equal-side marks', 'marks'),
        cb('Write the volume / area working underneath', 'working'),
        st.fit ? cb('Keep my sketch as well', 'keepSketch') : null,
      ),
    );
  }
  function renderChips() {
    chips.replaceChildren();
    if (!st.candidates.length) return;
    chips.append(h('div', { class: 'bd-sub' }, 'I think you drew:'));
    st.candidates.forEach(c => {
      const def2 = (c.kind === 'solid' ? SOLIDS : PLANES)[c.shape];
      const b = h(
        'button',
        {
          type: 'button',
          class: ['bd-chip', c.shape === st.shape && c.kind === st.kind && 'on'],
          'aria-pressed': String(c.shape === st.shape && c.kind === st.kind),
        },
        thumb(c.kind, c.shape, 40),
        h('span', {}, def2.name),
      );
      b.addEventListener('click', () => {
        pickCand(c);
        refresh(true);
      });
      chips.append(b);
    });
    if (st.note) chips.append(h('div', { class: 'bd-note' }, st.note));
  }
  function renderGallery() {
    gallery.replaceChildren();
    const tabs = h('div', { class: 'bd-tabs', role: 'tablist' });
    for (const [k, l] of [
      ['solid', '3D shapes'],
      ['plane', 'Flat shapes'],
    ]) {
      const b = h(
        'button',
        {
          type: 'button',
          role: 'tab',
          'aria-selected': String(st.kind === k),
          class: st.kind === k ? 'on' : '',
        },
        l,
      );
      b.addEventListener('click', () => {
        st.kind = k;
        st.shape = k === 'solid' ? 'cuboid' : 'triangle';
        st.roles = null;
        resetDims();
        refresh(true);
      });
      tabs.append(b);
    }
    const grid = h('div', { class: 'bd-grid' });
    for (const id of st.kind === 'solid' ? SOLID_IDS : PLANE_IDS) {
      const d = (st.kind === 'solid' ? SOLIDS : PLANES)[id];
      const b = h(
        'button',
        {
          type: 'button',
          class: ['bd-shape', id === st.shape && 'on'],
          title: `${d.name}${d.sw ? ' / ' + d.sw : ''}`,
          'aria-pressed': String(id === st.shape),
        },
        thumb(st.kind, id),
        h('span', {}, d.name),
      );
      b.addEventListener('click', () => {
        st.shape = id;
        st.roles = null;
        st.note = '';
        resetDims();
        refresh(true);
      });
      grid.append(b);
    }
    gallery.append(tabs, grid);
  }
  function refresh(full) {
    const ev = evalNow();
    if (full) {
      renderChips();
      renderGallery();
      renderFields();
      renderOptions();
    }
    msg.textContent = ev.error || ev.note || (ev.solved?.note ?? '');
    msg.className = 'bd-msg ' + (ev.error ? 'bad' : '');
    drawBtn.disabled = !!ev.error;
    renderPreview(ev);
    renderMeasures(ev);
    // two triangles can fit SSA data: let the teacher pick which one
    if (ev.solved?.solutions === 2 && !fieldsBox.querySelector('.bd-pick')) {
      const sel = select(
        [
          ['0', 'First triangle (acute at B)'],
          ['1', 'Second triangle (obtuse at B)'],
        ],
        String(st.dims.pick || 0),
        v => ((st.dims.pick = Number(v)), refresh(false)),
      );
      const f = field('Two triangles fit these numbers. Which one?', sel);
      f.classList.add('bd-pick');
      fieldsBox.append(f);
    } else if (ev.solved?.solutions !== 2) fieldsBox.querySelector('.bd-pick')?.remove();
  }
  async function commit() {
    const ev = evalNow();
    if (ev.error) return;
    drawBtn.disabled = true;
    try {
      const at = st.fit ? [st.fit.cx, st.fit.cy] : ctl.viewCentre();
      const r = await ctl.c.api.post(`/api/v1/sessions/${ctl.c.sid}/l4/geometry/commit`, {
        page: store.st.page,
        kind: st.kind,
        shape: st.shape,
        dims: ev.dims,
        view: st.kind === 'solid' ? st.view : undefined,
        unit: st.unit,
        x: at[0],
        y: at[1],
        fitW: st.fit ? Math.max(40, st.fit.w) : undefined,
        fitH: st.fit ? Math.max(40, st.fit.h) : undefined,
        replace: st.keepSketch ? [] : st.replace,
        labels: st.labels,
        hidden: st.hidden,
        marks: st.marks,
        working: st.working,
      });
      P.close();
      ctl.toast(`Drawn: ${def().name}.`, 'success');
      // our own change comes back through the stream only for others; load so we see exactly what the server stored
      await store.load(store.st.page);
      ctl.setSelection(r.ids.slice(0, 1));
    } catch (e) {
      ctl.toast(e.plain || e.message, 'error');
      drawBtn.disabled = false;
    }
  }
  body.append(
    h(
      'div',
      { class: 'bd-diag' },
      h('div', { class: 'bd-left' }, chips, gallery, fieldsBox, optsBox),
      h('div', { class: 'bd-right' }, preview, msg, measures),
    ),
    h(
      'div',
      { class: 'bd-actions' },
      drawBtn,
      textBtn('Cancel', () => P.close()),
    ),
    note('Tip: click a box to see which edge on your board it belongs to.'),
  );
  refresh(true);
  return P;
}

// From the selection bar: send the picked objects to the server to be read, then open the panel with what it found.
export async function makeAccurate(ctl) {
  const objs = ctl.selectedObjects().filter(o => ['stroke', 'line', 'rect', 'ellipse', 'poly'].includes(o.k));
  if (!objs.length)
    return ctl.toast(
      'Select the strokes of your sketch first (use the lasso, or drag a box around it).',
      'info',
    );
  ctl.toast('Reading your sketch…', 'info');
  try {
    const r = await ctl.c.api.post(`/api/v1/sessions/${ctl.c.sid}/l4/recognize`, {
      page: ctl.store.st.page,
      ids: objs.map(o => o.id),
    });
    const box = boundsOfMany(objs);
    if (!r.candidates.length) {
      ctl.toast(
        "I couldn't tell what this is yet. Pick the shape yourself and I'll draw it from your measurements.",
        'info',
      );
      return openDiagram(ctl, { replace: objs.map(o => o.id), box });
    }
    openDiagram(ctl, { candidates: r.candidates, replace: objs.map(o => o.id), box });
  } catch (e) {
    ctl.toast(e.plain || 'Could not read the sketch.', 'error');
  }
}
