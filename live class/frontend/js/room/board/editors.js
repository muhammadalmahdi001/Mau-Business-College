// Editors for the objects that are made from a few fields: graphs, formulas, tables, charts, code, mind-map nodes, symbols.
// Each editor changes the object in place (one undoable step per change) so a teacher can fix a number and see the picture update.
import * as V from './lib/vec.js';
import { newId } from './lib/scene.js';
import { SYMBOLS, SYMBOL_CATEGORIES, CHART_COLORS } from './lib/extras.js';
import { typeset } from './lib/mathlayout.js';
import { checkFunctions, GRAPH_DEFAULT, bestFit } from './lib/graphs.js';
import { layoutTree } from './lib/layout.js';
import { spokenToFormula } from './lib/speechmath.js';
import { paintPrim } from './paint.js';
import { h } from '../../core/dom.js';
import { panel, field, numInput, select, textBtn, note, glyph } from './ui.js';
import { lt } from '../../learn/i18n.js';

const upd = (ctl, o, p, label = 'edit') => ctl.store.commit([{ t: 'upd', id: o.id, p }], { label });
const add = (ctl, o, label) => {
  ctl.store.commit([{ t: 'add', o }], { label });
  ctl.setSelection([o.id]);
  return o;
};
const debounced = (fn, ms = 250) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};

// ---------------------------------------------------------------- inserting new objects at the middle of the view
export const insertAt = ctl => ctl.viewCentre();
export function insertGraph(ctl, fns = ['x^2 - 4']) {
  const [x, y] = insertAt(ctl);
  const o = add(ctl, { id: newId('o'), k: 'graph', x, y, fns, ...GRAPH_DEFAULT, line: 'roots' }, 'graph');
  openEditor(ctl, o);
}
export function insertFormula(ctl, src = 'x^2 + 3x - 4 = 0') {
  const [x, y] = insertAt(ctl);
  const o = add(ctl, { id: newId('o'), k: 'eq', x, y, src, size: 32 }, 'formula');
  openEditor(ctl, o);
}
export function insertTable(ctl, rows = 4, cols = 3) {
  const [x, y] = insertAt(ctl);
  const o = add(
    ctl,
    { id: newId('o'), k: 'table', x, y, rows, cols, cells: [], cw: 120, rh: 44, head: true },
    'table',
  );
  openEditor(ctl, o);
}
export function insertChart(ctl) {
  const [x, y] = insertAt(ctl);
  const o = add(
    ctl,
    {
      id: newId('o'),
      k: 'chart',
      x,
      y,
      type: 'bar',
      labels: ['A', 'B', 'C', 'D'],
      values: [4, 7, 3, 6],
      title: '',
      bw: 420,
      bh: 300,
    },
    'chart',
  );
  openEditor(ctl, o);
}
export function insertCode(ctl) {
  const [x, y] = insertAt(ctl);
  openEditor(
    ctl,
    add(
      ctl,
      { id: newId('o'), k: 'code', x, y, text: 'for i in range(3):\n    print(i)', size: 16, bw: 420 },
      'code',
    ),
  );
}
export function insertInstrument(ctl, kind) {
  const [x, y] = insertAt(ctl);
  const base = {
    ruler: { k: 'ruler', len: 420, unit: store0(ctl).meta.scale.unit === 'in' ? 'in' : 'cm' },
    protractor: { k: 'protractor', r: 170 },
    setsq: { k: 'setsq', size: 260, deg: '45' },
  }[kind];
  add(ctl, { id: newId('o'), x, y, ...base }, kind);
  ctl.toast(
    kind === 'ruler'
      ? 'Drag the ruler where you need it. Drawing with the pen along its edge gives a straight line.'
      : 'Drag it where you need it. The handle above it turns it.',
    'info',
  );
}
const store0 = ctl => ctl.store.st;
export function insertMind(ctl, parent = null) {
  const kids = ctl.store.objects().filter(o => o.k === 'line' && o.from === parent?.id).length;
  const [x, y] = parent ? [parent.x + 200, parent.y + (kids - 0.5) * 70] : insertAt(ctl);
  const node = {
    id: newId('o'),
    k: 'mind',
    x,
    y,
    text: parent ? 'Idea' : 'Topic',
    shape: parent ? 'pill' : 'ellipse',
    color: parent?.color,
  };
  const ops = [{ t: 'add', o: node }];
  if (parent)
    ops.push({
      t: 'add',
      o: {
        id: newId('o'),
        k: 'line',
        x1: 0,
        y1: 0,
        x2: 1,
        y2: 1,
        from: parent.id,
        to: node.id,
        head: 'none',
        color: '#1b3a4b',
        w: 2,
      },
    });
  ctl.store.commit(ops, { label: 'mind map' });
  ctl.setSelection([node.id]);
  ctl.editText?.(null, [0, 0]) && 0;
  openEditor(ctl, node);
}
export function tidyMind(ctl, root) {
  const nodes = ctl.store.objects().filter(o => o.k === 'mind');
  const edges = ctl.store
    .objects()
    .filter(o => o.k === 'line' && o.from && o.to)
    .map(o => ({ from: o.from, to: o.to }));
  const sizes = nodes.map(n => ({ id: n.id, w: n.bw || 120, h: n.bh || 42 }));
  const pos = layoutTree(sizes, edges, root.id, { origin: [root.x, root.y] });
  const ops = [];
  for (const [id, p] of pos) {
    const n = ctl.store.get(id);
    if (n && ctl.store.may(n)) ops.push({ t: 'upd', id, p: { x: Math.round(p.x), y: Math.round(p.y) } });
  }
  if (ops.length) ctl.store.commit(ops, { label: 'tidy mind map' });
}
export function connectTool(ctl) {
  let first = null;
  return {
    cursor: 'alias',
    down(e, p) {
      const hit = ctl.pickAt(p);
      if (!hit || hit.k === 'line') return ctl.hint?.('Click the first shape, then the second.');
      if (!first) {
        first = hit;
        ctl.setSelection([hit.id]);
        ctl.hint?.('Now click the shape to join it to.');
        return;
      }
      if (hit.id === first.id) return;
      add(
        ctl,
        {
          id: newId('o'),
          k: 'line',
          x1: 0,
          y1: 0,
          x2: 1,
          y2: 1,
          from: first.id,
          to: hit.id,
          head: ctl.style.connectHead,
          color: ctl.style.color,
          w: 2.5,
        },
        'connector',
      );
      first = null;
      ctl.hint?.('');
    },
    cancel() {
      first = null;
    },
  };
}

// ---------------------------------------------------------------- editors
export function openEditor(ctl, o) {
  if (!ctl.store.may(o)) return ctl.toast('This one belongs to someone else.', 'info');
  const fn = {
    graph: graphEditor,
    eq: eqEditor,
    table: tableEditor,
    chart: chartEditor,
    code: codeEditor,
    mind: mindEditor,
    symbol: symbolEditor,
    text: o => (ctl.editText(o), null),
    sticky: o => (ctl.editText(o), null),
    timer: null,
  }[o.k];
  if (fn) return fn(ctl, o);
  ctl.toast(
    'Drag, resize or turn this with the handles. Diagrams can be redrawn with the Diagrams tool.',
    'info',
  );
}

function graphEditor(ctl, o) {
  const P = panel(ctl, { id: 'edit', title: 'Graph' });
  const cur = () => ctl.store.get(o.id) || o;
  const fnsBox = h('div', { class: 'bd-fns' });
  const out = h('div', { class: 'bd-analysis', 'aria-live': 'polite' });
  const apply = debounced(p => upd(ctl, cur(), p, 'graph'));
  function fnRows() {
    fnsBox.replaceChildren();
    const fns = cur().fns || [];
    const errs = checkFunctions(fns);
    fns.forEach((src, i) => {
      const inp = h('input', {
        class: 'bd-in',
        value: src,
        'aria-label': `Function ${i + 1}`,
        placeholder: 'e.g. 2x + 1, x^2 - 4, sin(x)',
      });
      const colour = h('span', {
        class: 'bd-sw',
        style: {
          background: (cur().colors || ['#b3261e', '#1d5fa8', '#1e7b4a', '#8a5300', '#6a3fa0', '#1b3a4b'])[
            i % 6
          ],
        },
      });
      const e = h('div', { class: 'bd-err', role: 'alert' }, errs[i] || '');
      inp.addEventListener('input', () => {
        const next = [...cur().fns];
        next[i] = inp.value;
        e.textContent = checkFunctions([inp.value])[0] || '';
        apply({ fns: next });
      });
      const del = h(
        'button',
        { type: 'button', class: 'bd-x', 'aria-label': `Remove function ${i + 1}` },
        glyph('close', 16),
      );
      del.addEventListener('click', () => {
        const next = cur().fns.filter((_, j) => j !== i);
        upd(ctl, cur(), { fns: next }, 'graph');
        fnRows();
      });
      fnsBox.append(h('div', { class: 'bd-fn' }, colour, inp, del), e);
    });
  }
  fnRows();
  const addFn = textBtn('+ Another function', () => {
    if ((cur().fns || []).length >= 6) return;
    upd(ctl, cur(), { fns: [...(cur().fns || []), 'x'] }, 'graph');
    fnRows();
  });
  const presets = h(
    'div',
    { class: 'bd-chips' },
    ...[
      ['Straight line', 'y = 2x + 1'],
      ['Parabola', 'x^2 - 4'],
      ['Cubic', 'x^3 - 3x'],
      ['Sine', 'sin(x)'],
      ['Exponential', '2^x'],
      ['Reciprocal', '1/x'],
    ].map(([l, f]) =>
      textBtn(l, () => {
        upd(ctl, cur(), { fns: [...(cur().fns || []).slice(0, 5), f] }, 'graph');
        fnRows();
      }),
    ),
  );
  const rng = (key, label) =>
    field(
      label,
      numInput(cur()[key] ?? GRAPH_DEFAULT[key], {
        onInput: i => i.value !== '' && apply({ [key]: Number(i.value) }),
      }),
    );
  const tgl = (key, label) => {
    const i = h('input', { type: 'checkbox', checked: cur()[key] !== false });
    i.addEventListener('change', () => upd(ctl, cur(), { [key]: i.checked }, 'graph'));
    return h('label', { class: 'bd-check' }, i, h('span', {}, lt(label)));
  };
  const roots = h('input', { type: 'checkbox', checked: cur().line === 'roots' });
  roots.addEventListener('change', () => upd(ctl, cur(), { line: roots.checked ? 'roots' : null }, 'graph'));
  const fit = h('input', { type: 'checkbox', checked: cur().line === 'fit' });
  fit.addEventListener('change', () => upd(ctl, cur(), { line: fit.checked ? 'fit' : null }, 'graph'));
  const pts = h('textarea', {
    class: 'bd-in',
    rows: 4,
    placeholder: 'Plot points: one "x, y" per line',
    'aria-label': 'Points to plot',
  });
  pts.value = (cur().pts || []).map(p => `${p[0]}, ${p[1]}`).join('\n');
  pts.addEventListener('input', () => {
    const list = pts.value
      .split('\n')
      .map(l => l.split(/[,\s]+/).map(Number))
      .filter(p => p.length >= 2 && p.every(Number.isFinite))
      .slice(0, 60)
      .map(p => [p[0], p[1]]);
    apply({ pts: list });
  });
  const analyse = textBtn('Analyse the first function', async () => {
    const c = cur();
    out.textContent = 'Working…';
    try {
      const r = await ctl.c.api.post(`/api/v1/sessions/${ctl.c.sid}/l4/math/analyse`, {
        fn: (c.fns || [])[0] || '',
        xmin: c.xmin ?? -6,
        xmax: c.xmax ?? 6,
      });
      const fmtp = p => `(${V.fmt(p[0], 3)}, ${V.fmt(p[1], 3)})`;
      const lines = [
        `Roots: ${r.roots.length ? r.roots.map(x => V.fmt(x, 3)).join(', ') : 'none in this range'}`,
        `Crosses the y-axis at: ${r.yIntercept === null ? 'nowhere (undefined at 0)' : V.fmt(r.yIntercept, 3)}`,
        r.minimum ? `Lowest point: ${fmtp(r.minimum)}` : null,
        r.maximum ? `Highest point: ${fmtp(r.maximum)}` : null,
      ].filter(Boolean);
      out.replaceChildren(
        h('pre', {}, lines.join('\n')),
        textBtn('Write this on the board', () => {
          const b = cur();
          add(
            ctl,
            {
              id: newId('o'),
              k: 'text',
              x: b.x - (b.bw || 420) / 2,
              y: b.y + (b.bh || 320) / 2 + 36,
              text: lines.join('\n'),
              size: 18,
              font: 'mono',
            },
            'analysis',
          );
        }),
      );
    } catch (e) {
      out.textContent = e.plain || e.message;
    }
  });
  const fitInfo = h('div', { class: 'bd-hint' });
  const upFit = () => {
    const f = bestFit(cur().pts || []);
    fitInfo.textContent = f
      ? `Best-fit line: y = ${V.fmt(f.m, 3)}x ${f.c < 0 ? '−' : '+'} ${V.fmt(Math.abs(f.c), 3)}  (r = ${V.fmt(f.r, 3)})`
      : '';
  };
  pts.addEventListener('input', upFit);
  upFit();
  P.body.append(
    fnsBox,
    addFn,
    h('div', { class: 'bd-sub' }, 'Quick start'),
    presets,
    h(
      'div',
      { class: 'bd-row2' },
      rng('xmin', 'x from'),
      rng('xmax', 'x to'),
      rng('ymin', 'y from'),
      rng('ymax', 'y to'),
    ),
    h(
      'div',
      { class: 'bd-checks' },
      tgl('grid', 'Grid lines'),
      tgl('labels', 'Numbers on the axes'),
      h('label', { class: 'bd-check' }, roots, h('span', {}, 'Mark where it crosses the x-axis')),
      h('label', { class: 'bd-check' }, fit, h('span', {}, 'Draw the best-fit line through the points')),
    ),
    pts,
    fitInfo,
    analyse,
    out,
    note('Write functions the way you say them: 2x + 1, x^2 - 4, sin(x), sqrt(x), 1/x, 2^x.'),
  );
}

const SNIPPETS = [
  ['x²', '^2'],
  ['xₙ', '_n'],
  ['a/b', '()/()'],
  ['√', 'sqrt()'],
  ['∛', 'root(3, )'],
  ['π', 'pi'],
  ['≤', '<='],
  ['≥', '>='],
  ['≠', '!='],
  ['±', '+-'],
  ['→', '->'],
  ['∑', 'sum(i=1, n, i)'],
  ['∫', 'int(0, 1, x dx)'],
  ['θ', 'theta'],
  ['α', 'alpha'],
  ['Δ', 'Delta'],
  ['°', 'deg'],
  ['H₂O', 'chem(H2O)'],
  ['|x|', 'abs()'],
];
function eqEditor(ctl, o) {
  const P = panel(ctl, { id: 'edit', title: 'Formula' });
  const cur = () => ctl.store.get(o.id) || o;
  const ta = h('textarea', { class: 'bd-in', rows: 3, 'aria-label': 'Formula', spellcheck: 'false' });
  ta.value = cur().src || '';
  const prev = h('canvas', {
    class: 'bd-prev small',
    width: 560,
    height: 130,
    'aria-label': 'Formula preview',
  });
  const draw = () => {
    const g = prev.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, prev.width, prev.height);
    const t = typeset(ta.value || ' ', 34);
    const k = Math.min(1, (prev.width - 30) / Math.max(t.w, 1), (prev.height - 20) / Math.max(t.h, 1));
    g.translate((prev.width - t.w * k) / 2, (prev.height - t.h * k) / 2);
    g.scale(k, k);
    for (const m of t.prims) paintPrim(g, m);
  };
  const save = debounced(() => upd(ctl, cur(), { src: ta.value.slice(0, 600) }, 'formula'), 300);
  ta.addEventListener('input', () => {
    draw();
    save();
  });
  const snippets = h(
    'div',
    { class: 'bd-chips' },
    SNIPPETS.map(([l, s]) => {
      const b = textBtn(
        l,
        () => {
          const i = ta.selectionStart;
          ta.setRangeText(s, i, ta.selectionEnd, 'end');
          const at = s.indexOf('()');
          if (at >= 0) ta.setSelectionRange(i + at + 1, i + at + 1);
          ta.focus();
          ta.dispatchEvent(new Event('input'));
        },
        { title: s },
      );
      return b;
    }),
  );
  const spoken = h('input', {
    class: 'bd-in',
    placeholder: 'Or type it in words: x squared plus two x equals five',
    'aria-label': 'Formula in words',
  });
  spoken.addEventListener('change', () => {
    const f = spokenToFormula(spoken.value);
    if (f) {
      ta.value = f;
      ta.dispatchEvent(new Event('input'));
    }
  });
  const size = field(
    'Size',
    numInput(cur().size || 28, {
      min: 8,
      max: 300,
      onInput: i => i.value && upd(ctl, cur(), { size: Number(i.value) }, 'formula'),
    }),
  );
  P.body.append(
    prev,
    ta,
    snippets,
    spoken,
    size,
    note('Fractions: (x+1)/(x-1). Powers: x^2. Roots: sqrt(x). Chemistry: chem(2H2 + O2 -> 2H2O).'),
  );
  draw();
  ta.focus();
}

function tableEditor(ctl, o) {
  const P = panel(ctl, { id: 'edit', title: 'Table', wide: true });
  const cur = () => ctl.store.get(o.id) || o;
  const grid = h('div', { class: 'bd-tgrid' });
  const draw = () => {
    const c = cur(),
      R = c.rows || 3,
      C = c.cols || 3;
    grid.replaceChildren();
    grid.style.gridTemplateColumns = `repeat(${C}, minmax(70px, 1fr))`;
    for (let r = 0; r < R; r++)
      for (let k = 0; k < C; k++) {
        const i = h('input', {
          class: 'bd-in',
          value: (c.cells || [])[r * C + k] || '',
          'aria-label': `Row ${r + 1}, column ${k + 1}`,
        });
        i.addEventListener('input', () => {
          const cells = (cur().cells || []).slice();
          while (cells.length < R * C) cells.push('');
          cells[r * C + k] = i.value.slice(0, 120);
          debouncedSave(cells);
        });
        grid.append(i);
      }
  };
  const debouncedSave = debounced(cells => upd(ctl, cur(), { cells }, 'table'), 300);
  const resize = (R, C) => {
    const c = cur(),
      oldR = c.rows || 3,
      oldC = c.cols || 3;
    const cells = [];
    for (let r = 0; r < R; r++)
      for (let k = 0; k < C; k++) cells.push(r < oldR && k < oldC ? (c.cells || [])[r * oldC + k] || '' : '');
    upd(ctl, c, { rows: R, cols: C, cells }, 'table');
    draw();
  };
  const rows = numInput(cur().rows || 3, {
    min: 1,
    max: 30,
    step: 1,
    onInput: i => i.value && resize(V.clamp(Math.round(Number(i.value)), 1, 30), cur().cols || 3),
  });
  const cols = numInput(cur().cols || 3, {
    min: 1,
    max: 12,
    step: 1,
    onInput: i => i.value && resize(cur().rows || 3, V.clamp(Math.round(Number(i.value)), 1, 12)),
  });
  const head = h('input', { type: 'checkbox', checked: cur().head !== false });
  head.addEventListener('change', () => upd(ctl, cur(), { head: head.checked }, 'table'));
  const csv = h('textarea', {
    class: 'bd-in',
    rows: 3,
    placeholder: 'Paste from a spreadsheet here (tab or comma separated), then press Fill',
  });
  const fill = textBtn('Fill the table from this', () => {
    const lines = csv.value
      .split('\n')
      .map(l => l.replace(/\r/g, ''))
      .filter(l => l.trim().length);
    if (!lines.length) return;
    const split = l => (l.includes('\t') ? l.split('\t') : l.split(','));
    const rowsA = lines.slice(0, 30).map(split);
    const C = Math.min(12, Math.max(...rowsA.map(r => r.length)));
    const cells = [];
    for (const r of rowsA) for (let k = 0; k < C; k++) cells.push((r[k] || '').trim().slice(0, 120));
    upd(ctl, cur(), { rows: rowsA.length, cols: C, cells }, 'table');
    draw();
  });
  P.body.append(
    h(
      'div',
      { class: 'bd-row2' },
      field('Rows', rows),
      field('Columns', cols),
      h('label', { class: 'bd-check' }, head, h('span', {}, 'First row is a heading')),
    ),
    grid,
    csv,
    fill,
  );
  draw();
}

function chartEditor(ctl, o) {
  const P = panel(ctl, { id: 'edit', title: 'Chart' });
  const cur = () => ctl.store.get(o.id) || o;
  const rowsBox = h('div', { class: 'bd-crows' });
  const save = debounced(p => upd(ctl, cur(), p, 'chart'), 250);
  const draw = () => {
    rowsBox.replaceChildren();
    const c = cur();
    (c.values || []).forEach((v, i) => {
      const l = h('input', {
        class: 'bd-in',
        value: (c.labels || [])[i] || '',
        'aria-label': `Label ${i + 1}`,
      });
      const n = h('input', {
        class: 'bd-in',
        type: 'number',
        step: 'any',
        value: String(v),
        'aria-label': `Value ${i + 1}`,
      });
      const sw = h('span', { class: 'bd-sw', style: { background: CHART_COLORS[i % 8] } });
      const del = h(
        'button',
        { type: 'button', class: 'bd-x', 'aria-label': `Remove row ${i + 1}` },
        glyph('close', 16),
      );
      l.addEventListener('input', () => {
        const labels = (cur().labels || []).slice();
        labels[i] = l.value.slice(0, 40);
        save({ labels });
      });
      n.addEventListener('input', () => {
        const values = cur().values.slice();
        values[i] = Number(n.value) || 0;
        save({ values });
      });
      del.addEventListener('click', () => {
        if (cur().values.length < 2) return;
        upd(
          ctl,
          cur(),
          {
            values: cur().values.filter((_, j) => j !== i),
            labels: (cur().labels || []).filter((_, j) => j !== i),
          },
          'chart',
        );
        draw();
      });
      rowsBox.append(h('div', { class: 'bd-crow' }, sw, l, n, del));
    });
  };
  const type = select(
    [
      ['bar', 'Bar chart'],
      ['pie', 'Pie chart'],
      ['line', 'Line chart'],
    ],
    cur().type || 'bar',
    v => upd(ctl, cur(), { type: v }, 'chart'),
  );
  const title = h('input', {
    class: 'bd-in',
    value: cur().title || '',
    'aria-label': 'Chart title',
    placeholder: 'Title',
  });
  title.addEventListener('input', () => save({ title: title.value.slice(0, 80) }));
  const addRow = textBtn('+ Add a bar', () => {
    if ((cur().values || []).length >= 24) return;
    upd(
      ctl,
      cur(),
      { values: [...cur().values, 0], labels: [...(cur().labels || []), `Item ${cur().values.length + 1}`] },
      'chart',
    );
    draw();
  });
  P.body.append(field('Type', type), field('Title', title), rowsBox, addRow);
  draw();
}

function codeEditor(ctl, o) {
  const P = panel(ctl, { id: 'edit', title: 'Code or text block' });
  const cur = () => ctl.store.get(o.id) || o;
  const ta = h('textarea', { class: 'bd-in mono', rows: 10, spellcheck: 'false', 'aria-label': 'Code' });
  ta.value = cur().text || '';
  const save = debounced(() => upd(ctl, cur(), { text: ta.value.slice(0, 4000) }, 'code'), 300);
  ta.addEventListener('input', save);
  ta.addEventListener('keydown', e => {
    if (e.key === 'Tab') {
      e.preventDefault();
      ta.setRangeText('    ', ta.selectionStart, ta.selectionEnd, 'end');
      save();
    }
  });
  P.body.append(
    ta,
    field(
      'Text size',
      numInput(cur().size || 16, {
        min: 8,
        max: 60,
        onInput: i => i.value && upd(ctl, cur(), { size: Number(i.value) }, 'code'),
      }),
    ),
  );
  ta.focus();
}

function mindEditor(ctl, o) {
  const P = panel(ctl, { id: 'edit', title: 'Mind map idea' });
  const cur = () => ctl.store.get(o.id) || o;
  const t = h('input', { class: 'bd-in', value: cur().text || '', 'aria-label': 'Idea' });
  t.addEventListener(
    'input',
    debounced(() => upd(ctl, cur(), { text: t.value.slice(0, 200) }, 'mind map'), 250),
  );
  P.body.append(
    field('Idea', t),
    h(
      'div',
      { class: 'bd-row2' },
      textBtn('+ Add a branch from this', () => insertMind(ctl, cur()), { kind: 'primary' }),
      textBtn('Tidy the whole map', () => tidyMind(ctl, cur())),
    ),
    select(
      [
        ['pill', 'Rounded'],
        ['box', 'Box'],
        ['ellipse', 'Oval'],
      ],
      cur().shape || 'pill',
      v => upd(ctl, cur(), { shape: v }, 'mind map'),
    ),
    note('Every branch is joined by a line that follows the ideas when you move them.'),
  );
  t.focus();
  t.select();
}

function symbolEditor(ctl, o) {
  const P = panel(ctl, { id: 'edit', title: SYMBOLS[o.sym]?.name || 'Symbol' });
  const cur = () => ctl.store.get(o.id) || o;
  const l = h('input', {
    class: 'bd-in',
    value: cur().label || '',
    placeholder: 'e.g. R1 = 10 Ω',
    'aria-label': 'Label under the symbol',
  });
  l.addEventListener(
    'input',
    debounced(() => upd(ctl, cur(), { label: l.value.slice(0, 60) || null }, 'symbol'), 250),
  );
  P.body.append(
    field('Label under it', l),
    field(
      'Size',
      numInput(cur().size || 100, {
        min: 10,
        max: 600,
        onInput: i => i.value && upd(ctl, cur(), { size: Number(i.value) }, 'symbol'),
      }),
    ),
  );
  l.focus();
}

// ---------------------------------------------------------------- the symbol picker
export function openSymbols(ctl) {
  const P = panel(ctl, { id: 'symbols', title: 'Symbols and parts', wide: true });
  let cat = SYMBOL_CATEGORIES[0],
    q = '';
  const tabs = h('div', { class: 'bd-tabs', role: 'tablist' });
  const grid = h('div', { class: 'bd-grid' });
  const search = h('input', {
    class: 'bd-in',
    placeholder: 'Search: resistor, beaker, AND gate …',
    'aria-label': 'Search symbols',
  });
  const thumb = id => {
    const cv = h('canvas', { width: 100, height: 100, class: 'bd-thumb', 'aria-hidden': 'true' });
    const g = cv.getContext('2d');
    g.scale(1, 1);
    g.translate(50, 50);
    g.scale(0.9, 0.9);
    for (const m of SYMBOLS[id].prims()) {
      const mm = { ...m, stroke: m.t === 'text' ? undefined : '#14201c', w: 2.6, color: '#14201c' };
      if (m.fill) mm.fill = '#14201c';
      paintPrim(g, mm);
    }
    return cv;
  };
  const draw = () => {
    tabs.replaceChildren(
      ...SYMBOL_CATEGORIES.map(c => {
        const b = h(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': String(c === cat && !q),
            class: c === cat && !q ? 'on' : '',
          },
          c,
        );
        b.addEventListener('click', () => ((cat = c), (q = ''), (search.value = ''), draw()));
        return b;
      }),
    );
    grid.replaceChildren();
    for (const [id, d] of Object.entries(SYMBOLS)) {
      if (q ? !(d.name + ' ' + id + ' ' + d.cat).toLowerCase().includes(q) : d.cat !== cat) continue;
      const b = h(
        'button',
        { type: 'button', class: ['bd-shape', ctl.armedSymbol === id && 'on'], title: d.name },
        thumb(id),
        h('span', {}, d.name),
      );
      b.addEventListener('click', () => {
        ctl.armedSymbol = id;
        ctl.setTool('symbol');
        ctl.hint?.(`Click on the board to place the ${d.name.toLowerCase()}. Hold Shift to place several.`);
        draw();
      });
      grid.append(b);
    }
  };
  search.addEventListener('input', () => ((q = search.value.trim().toLowerCase()), draw()));
  P.body.append(
    search,
    tabs,
    grid,
    note(
      'Parts snap to the grid. Turn or resize them with the handles, and join them with the Connect tool.',
    ),
  );
  draw();
}
