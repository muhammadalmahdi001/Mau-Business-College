// The board's controls: tool column, top bar (pages, undo, zoom, more), style strip, and the bar that floats over a selection.
import * as V from './lib/vec.js';
import { SHAPES } from './draw.js';
import { h } from '../../core/dom.js';
import { tbtn, textBtn, glyph, select } from './ui.js';
import { lt } from '../../learn/i18n.js';

const COLOURS = ['#14201c', '#b3261e', '#1d5fa8', '#1e7b4a', '#8a5300', '#6a3fa0', '#c4620a', '#ffffff'];
const FILLS = ['none', '#fde4e1', '#dbe9f8', '#dcf2e4', '#fff3a3', '#eadcf7', '#f3d9c0'];

export function buildToolbar(ctl, act) {
  const staff = ctl.c.isStaff;
  const buttons = new Map();
  const tool = (id, g, label, key) => {
    const b = tbtn(g, label, () => ctl.setTool(id), { key, pressed: ctl.tool === id });
    buttons.set(id, b);
    return b;
  };
  const group = (...kids) => h('div', { class: 'bd-group-t' }, kids.filter(Boolean));
  const left = h(
    'nav',
    { class: 'bd-tools', 'aria-label': 'Board tools' },
    group(
      tool('select', 'select', 'Select and move', 'V'),
      tool('lasso', 'lasso', 'Lasso: draw around things', 'L'),
    ),
    group(
      tool('pen', 'pen', 'Pen', 'P'),
      tool('highlighter', 'highlighter', 'Highlighter', 'H'),
      tool('eraser', 'eraser', 'Eraser', 'E'),
    ),
    group(
      tool('shape', 'shape', 'Shapes: lines, arrows, boxes, triangles', 'S'),
      tool('text', 'text', 'Type text', 'T'),
      tool('sticky', 'sticky', 'Sticky note', 'N'),
      tool('connect', 'mind', 'Join two shapes with a line that follows them'),
    ),
    staff
      ? group(
          tbtn('solid', 'Diagrams: cubes, cylinders, triangles with real measurements', act.diagrams),
          tbtn('graph', 'Graph a function', act.graph),
          tbtn('formula', 'Formula', act.formula),
          tbtn('table', 'Table', act.table),
          tbtn('chart', 'Chart', act.chart),
          tbtn('symbol', 'Symbols: circuits, gates, flowcharts, lab glass', act.symbols),
          tbtn('image', 'Add a picture', act.image),
          tbtn('code', 'Code block', act.code),
          tbtn('mind', 'Mind map', act.mind),
        )
      : group(
          tbtn('symbol', 'Symbols', act.symbols),
          tbtn('formula', 'Formula', act.formula, { disabled: !ctl.store.st.canDraw }),
        ),
    group(
      tbtn('ruler', 'Ruler (draw along its edge)', () => act.instrument('ruler')),
      tbtn('protractor', 'Protractor', () => act.instrument('protractor')),
      tbtn('setsq', 'Set square', () => act.instrument('setsq')),
      tool('measure', 'measure', 'Measure a length or angle', 'M'),
      tool('dim', 'dim', 'Put a measured dimension line on a drawing', 'D'),
    ),
    staff
      ? group(
          tbtn('mic', 'Speak to the board (Ctrl+Shift+M)', act.voice, { pressed: false }),
          tool('laser', 'laser', 'Laser pointer', 'X'),
          tbtn('spot', 'Spotlight: dim everything except one area', act.spotlight),
          tbtn('timer', 'Timer', act.timer),
          tbtn('dice', 'Pick a learner / make groups', act.picker),
          tbtn('groups', 'Learners at the board', act.turns),
        )
      : group(tbtn('hand', 'Ask the trainer for a turn to draw', act.askTurn)),
    group(tool('hand', 'hand', 'Move the board (or hold Space)')),
  );
  const micBtn = left.querySelector('[aria-label^="Speak to the board"]');
  ctl.on('voice', () => micBtn?.setAttribute('aria-pressed', String(!!ctl.voice?.active())));
  // --- top bar
  const undoB = tbtn('undo', 'Undo', () => ctl.store.undo(), { key: 'Ctrl+Z', small: true });
  const redoB = tbtn('redo', 'Redo', () => ctl.store.redo(), { key: 'Ctrl+Shift+Z', small: true });
  const pageLabel = h('button', { type: 'button', class: 'bd-pagelabel', title: 'Pages' }, 'Page 1');
  pageLabel.addEventListener('click', act.pages);
  const zoomLabel = h('span', { class: 'bd-zoom', 'aria-live': 'off' }, '100%');
  const conn = h('span', { class: 'bd-conn', role: 'status' }, '');
  const mk = (g, l, f, o) => tbtn(g, l, f, { small: true, ...o });
  // Wider board: the room page gives the side panel most of the width; this gives the board the whole row.
  const roomPage = () => document.querySelector('.room-page');
  const bigB = mk(
    'expand',
    'Make the board bigger',
    () => {
      const on = roomPage()?.classList.toggle('board-max');
      bigB.setAttribute('aria-pressed', String(!!on));
      bigB.setAttribute('aria-label', on ? 'Make the board smaller' : 'Make the board bigger');
    },
    { pressed: false },
  );
  const top = h(
    'div',
    { class: 'bd-top' },
    h(
      'div',
      { class: 'bd-top-l' },
      mk('page', 'Previous page', () => ctl.gotoPage('prev')),
      pageLabel,
      mk('page', 'Next page', () => ctl.gotoPage('next')),
      staff ? textBtn('+ Page', act.newPage, { title: 'Add a blank page' }) : null,
    ),
    h(
      'div',
      { class: 'bd-top-m' },
      undoB,
      redoB,
      mk('zoomout', 'Zoom out', () => ctl.zoomAt(1 / 1.25, ctl.size().w / 2, ctl.size().h / 2), { key: '-' }),
      zoomLabel,
      mk('zoomin', 'Zoom in', () => ctl.zoomAt(1.25, ctl.size().w / 2, ctl.size().h / 2), { key: '+' }),
      mk('fit', 'Fit the page', () => ctl.fitFrame(), { key: '0' }),
    ),
    h(
      'div',
      { class: 'bd-top-r' },
      conn,
      bigB,
      staff ? mk('history', 'Replay and saved copies', act.history) : null,
      staff ? mk('library', 'My saved diagrams and pages', act.library) : null,
      mk('export', 'Download the board', act.export),
      mk('settings', 'My board settings', act.settings),
      mk('help', 'Shortcuts and tips', act.help),
      mk('more', 'Find a tool or action (Ctrl+K)', act.palette),
    ),
  );
  // --- style strip
  const style = h('div', { class: 'bd-style', role: 'group', 'aria-label': 'Pen and shape style' });
  const swatches = () =>
    COLOURS.map(c => {
      const b = h('button', {
        type: 'button',
        class: ['bd-swatch', c === ctl.style.color && 'on'],
        style: { background: c },
        'aria-label': `Colour ${c}`,
        'aria-pressed': String(c === ctl.style.color),
      });
      b.addEventListener('click', () => ctl.setColor(c));
      return b;
    });
  const custom = h('input', {
    type: 'color',
    class: 'bd-colour',
    value: ctl.style.color,
    'aria-label': 'Choose another colour',
  });
  custom.addEventListener('input', () => ctl.setColor(custom.value));
  const width = h('input', {
    type: 'range',
    min: 1,
    max: 24,
    step: 1,
    value: ctl.style.w,
    class: 'bd-range w',
    'aria-label': 'Line thickness',
  });
  width.addEventListener('input', () => ctl.setWidth(Number(width.value)));
  const eraseSize = h('input', {
    type: 'range',
    min: 6,
    max: 60,
    step: 2,
    value: ctl.style.eraser,
    class: 'bd-range w',
    'aria-label': 'Eraser size',
  });
  eraseSize.addEventListener(
    'input',
    () => ((ctl.style.eraser = Number(eraseSize.value)), ctl.requestDraw()),
  );
  const favs = () =>
    (ctl.prefs.pens || []).slice(0, 5).map((p, i) => {
      const b = h(
        'button',
        {
          type: 'button',
          class: 'bd-fav',
          title: `Favourite pen ${i + 1}: ${p.kind}`,
          'aria-label': `Favourite pen ${i + 1}`,
        },
        h('span', { style: { background: p.color, height: `${Math.min(14, 2 + p.w / 2)}px` } }),
      );
      b.addEventListener('click', () => {
        ctl.style.color = p.kind === 'highlighter' ? ctl.style.color : p.color;
        if (p.kind === 'highlighter')
          (ctl.style.hlColor = p.color), (ctl.style.hlWidth = p.w), ctl.setTool('highlighter');
        else (ctl.style.w = p.w), ctl.setTool('pen');
        renderStyle();
      });
      b.addEventListener('contextmenu', e => {
        e.preventDefault();
        const pens = ctl.prefs.pens.slice();
        pens[i] = {
          color: ctl.tool === 'highlighter' ? ctl.style.hlColor : ctl.style.color,
          w: ctl.tool === 'highlighter' ? ctl.style.hlWidth : ctl.style.w,
          kind: ctl.tool === 'highlighter' ? 'highlighter' : 'pen',
        };
        ctl.savePrefs({ pens });
        ctl.toast(`Favourite pen ${i + 1} now holds your current pen.`, 'info');
        renderStyle();
      });
      return b;
    });
  const shapeChips = () =>
    SHAPES.map(([id, l]) => {
      const b = h(
        'button',
        {
          type: 'button',
          class: ['bd-chipb', ctl.style.shape === id && 'on'],
          'aria-pressed': String(ctl.style.shape === id),
        },
        lt(l),
      );
      b.addEventListener('click', () => ((ctl.style.shape = id), renderStyle()));
      return b;
    });
  const fillRow = () =>
    FILLS.map(c => {
      const b = h('button', {
        type: 'button',
        class: ['bd-swatch', 'fill', c === (ctl.style.fill || 'none') && 'on'],
        style: {
          background:
            c === 'none' ? 'repeating-linear-gradient(45deg,#fff,#fff 4px,#e3ebe7 4px,#e3ebe7 5px)' : c,
        },
        'aria-label': c === 'none' ? 'No fill' : `Fill ${c}`,
        'aria-pressed': String(c === (ctl.style.fill || 'none')),
      });
      b.addEventListener('click', () => {
        ctl.style.fill = c;
        if (ctl.selection.size) ctl.act.style({ fill: c === 'none' ? null : c });
        renderStyle();
      });
      return b;
    });
  const toggle = (label, key) => {
    const b = h(
      'button',
      {
        type: 'button',
        class: ['bd-chipb', ctl.style[key] && 'on'],
        'aria-pressed': String(!!ctl.style[key]),
      },
      lt(label),
    );
    b.addEventListener('click', () => ((ctl.style[key] = !ctl.style[key]), renderStyle()));
    return b;
  };
  function renderStyle() {
    const t = ctl.tool;
    const kids = [];
    const colours = () => kids.push(h('div', { class: 'bd-sw-row' }, swatches(), custom));
    custom.value = /^#[0-9a-f]{6}$/i.test(ctl.style.color) ? ctl.style.color : '#14201c';
    width.value = ctl.style.w;
    if (
      [
        'pen',
        'highlighter',
        'shape',
        'select',
        'lasso',
        'text',
        'sticky',
        'symbol',
        'connect',
        'dim',
      ].includes(t)
    )
      colours();
    if (['pen', 'shape', 'select', 'lasso', 'connect'].includes(t))
      kids.push(h('label', { class: 'bd-lbl' }, 'Thickness', width));
    if (t === 'pen' || t === 'highlighter')
      kids.push(
        h(
          'div',
          { class: 'bd-favs', title: 'Right-click a favourite to store your current pen there' },
          favs(),
        ),
      );
    if (t === 'shape')
      kids.push(
        h('div', { class: 'bd-chiprow' }, shapeChips()),
        h('div', { class: 'bd-sw-row' }, h('span', { class: 'bd-lbl' }, 'Fill'), fillRow()),
      );
    if (t === 'eraser') {
      kids.push(h('label', { class: 'bd-lbl' }, 'Size', eraseSize));
      const mode = select(
        [
          ['part', 'Rub out part of a line'],
          ['object', 'Remove the whole thing'],
        ],
        ctl.style.eraseMode,
        v => (ctl.style.eraseMode = v),
      );
      kids.push(mode);
    }
    if (t === 'text' || t === 'sticky') {
      const size = h('input', {
        type: 'number',
        min: 8,
        max: 200,
        step: 2,
        value: ctl.style.fontSize,
        class: 'bd-in sm',
        'aria-label': 'Text size',
      });
      size.addEventListener('input', () => size.value && (ctl.style.fontSize = Number(size.value)));
      kids.push(
        h('label', { class: 'bd-lbl' }, 'Size', size),
        toggle('Bold', 'bold'),
        toggle('Italic', 'italic'),
        toggle('Underline', 'under'),
        toggle('Bullet', 'bullet'),
      );
    }
    if (t === 'laser')
      kids.push(h('div', { class: 'bd-hint' }, 'Move over the board: everyone sees a red trail.'));
    if (t === 'connect')
      kids.push(
        h(
          'div',
          { class: 'bd-chiprow' },
          [
            ['none', 'Plain line'],
            ['end', 'Arrow'],
            ['both', 'Both ends'],
          ].map(([v, l]) => {
            const b = h(
              'button',
              {
                type: 'button',
                class: ['bd-chipb', ctl.style.connectHead === v && 'on'],
                'aria-pressed': String(ctl.style.connectHead === v),
              },
              l,
            );
            b.addEventListener('click', () => ((ctl.style.connectHead = v), renderStyle()));
            return b;
          }),
        ),
      );
    style.replaceChildren(...kids);
    style.hidden = kids.length === 0;
    for (const [id, b] of buttons) b.setAttribute('aria-pressed', String(id === t));
  }
  ctl.on('tool', renderStyle);
  ctl.on('style', renderStyle);
  // --- selection bar
  const sel = h('div', {
    class: 'bd-sel',
    role: 'toolbar',
    'aria-label': 'What to do with the selection',
    hidden: true,
  });
  const sb = (g, l, f) => tbtn(g, l, f, { small: true });
  function renderSel() {
    const objs = ctl.selectedObjects();
    if (!objs.length || (ctl.tool !== 'select' && ctl.tool !== 'lasso')) {
      sel.hidden = true;
      return;
    }
    const mine = objs.filter(o => ctl.store.may(o));
    const kinds = new Set(objs.map(o => o.k));
    const sketch = objs.some(o => ['stroke', 'line', 'rect', 'ellipse', 'poly'].includes(o.k));
    const hasStrokes = objs.some(o => o.k === 'stroke');
    const hasText = objs.some(o => o.k === 'text');
    const kids = [];
    if (staff && sketch)
      kids.push(
        h(
          'button',
          { type: 'button', class: 'bd-magic', title: 'Turn this sketch into an exact, labelled drawing' },
          glyph('magic', 18),
          h('span', {}, 'Make accurate'),
        ),
      );
    if (kids[0]) kids[0].addEventListener('click', act.makeAccurate);
    if (hasStrokes)
      kids.push(
        textBtn(
          'Tidy shapes',
          () => ctl.act.tidy() || ctl.toast('Nothing here looks like a clean shape yet.', 'info'),
          { title: 'Straighten lines and round off circles you drew' },
        ),
      );
    if (hasStrokes && staff)
      kids.push(
        textBtn('Handwriting to text', act.handwriting, { title: 'Turn your handwriting into typed text' }),
      );
    if (
      objs.length === 1 &&
      ['graph', 'eq', 'table', 'chart', 'code', 'mind', 'symbol', 'text', 'sticky'].includes(objs[0].k)
    )
      kids.push(textBtn('Edit', () => ctl.emit('edit', objs[0])));
    if (objs.length === 1 && ['solid', 'plane'].includes(objs[0].k))
      kids.push(textBtn('Change measurements', () => act.editDiagram(objs[0])));
    if (hasText)
      kids.push(
        sb('text', 'Bigger text', () => ctl.act.textStyle({ size: 'bigger' })),
        textBtn('B', () => ctl.act.textStyle({ bold: 'toggle' }), { title: 'Bold' }),
        textBtn('U', () => ctl.act.textStyle({ under: 'toggle' }), { title: 'Underline' }),
      );
    kids.push(
      sb('copy', 'Duplicate', () => ctl.act.duplicate()),
      sb('trash', 'Delete', () => ctl.act.delete()),
    );
    if (objs.length > 1) kids.push(sb('group', 'Group so they move together', () => ctl.act.group()));
    if (objs.some(o => o.g)) kids.push(textBtn('Ungroup', () => ctl.act.ungroup()));
    if (objs.length > 1) kids.push(textBtn('Align', act.alignMenu));
    kids.push(sb('front', 'Bring to front', () => ctl.act.order('front')));
    if (staff)
      kids.push(
        sb('lock', objs.every(o => o.lock) ? 'Unlock' : 'Lock so it cannot be moved', () =>
          ctl.act.lock(!objs.every(o => o.lock)),
        ),
      );
    if (staff) kids.push(sb('library', 'Save for later', act.saveSel));
    if (!mine.length)
      kids.splice(0, kids.length, h('span', { class: 'bd-hint' }, 'This belongs to someone else.'));
    sel.replaceChildren(...kids);
    sel.hidden = false;
    const box = ctl.selectionBox();
    if (box) {
      const [sx, sy] = ctl.toScreen([box.x + box.w / 2, box.y]);
      const r = ctl.canvas.getBoundingClientRect();
      sel.style.left = `${V.clamp(sx, 150, r.width - 150)}px`;
      sel.style.top = `${Math.max(8, sy - 56)}px`;
    }
    void kinds;
  }
  ctl.on('selection', renderSel);
  ctl.on('view', () => {
    zoomLabel.textContent = `${Math.round(ctl.view.z * 100)}%`;
    if (!sel.hidden) renderSel();
  });
  ctl.on('tool', renderSel);
  ctl.store.subscribe(what => {
    undoB.disabled = !ctl.store.canUndo();
    redoB.disabled = !ctl.store.canRedo();
    const st = ctl.store.st;
    const i = st.pages.findIndex(p => p.id === st.page);
    pageLabel.textContent =
      `${st.meta.name || 'Page'} ${st.meta.name ? '' : i + 1}`.trim() + ` of ${st.pages.length}`;
    conn.textContent = !st.online
      ? lt('Offline: changes will be sent when you are back')
      : st.pending
        ? lt('Saving…')
        : '';
    conn.className = 'bd-conn' + (!st.online ? ' bad' : '');
    if (what === 'scene' && !sel.hidden) renderSel();
  });
  renderStyle();
  undoB.disabled = redoB.disabled = true;
  return { left, top, style, sel, refresh: renderStyle };
}
