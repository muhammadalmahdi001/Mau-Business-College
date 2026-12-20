// The whiteboard tab. Assembles the board: data layer, drawing surface, tools, controls, panels and the live events of the room.
import { h } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import * as V from './lib/vec.js';
import { setResolver, pick, boundsOfMany, primsOf, objectsOf, FRAME } from './lib/scene.js';
import './lib/solids.js';
import './lib/plane.js';
import './lib/graphs.js';
import './lib/mathlayout.js';
import { clock } from './lib/extras.js';
import { paintBackground, paintPrim } from './paint.js';
import { createStore } from './store.js';
import { createView } from './view.js';
import { createSelection } from './select.js';
import { createDrawTools } from './draw.js';
import { createMiscTools } from './misc.js';
import { createInput } from './input.js';
import { buildToolbar } from './toolbar.js';
import { openDiagram, makeAccurate } from './diagram.js';
import { createVoice } from './voice-ui.js';
import { handwritingToText } from './handwriting.js';
import {
  insertGraph,
  insertFormula,
  insertTable,
  insertChart,
  insertCode,
  insertInstrument,
  insertMind,
  openEditor,
  openSymbols,
  connectTool,
} from './editors.js';
import { openTimer, openPicker, openTurns, startSpotlight, setupFollow } from './teach.js';
import {
  openPages,
  openHistory,
  openLibrary,
  openExport,
  openSettings,
  openHelp,
  openPalette,
  saveSelectionToLibrary,
} from './manage.js';
import { panel, textBtn, closeAllPanels } from './ui.js';

const DEFAULT_PREFS = {
  pens: [
    { color: '#14201c', w: 3, kind: 'pen' },
    { color: '#b3261e', w: 3, kind: 'pen' },
    { color: '#1d5fa8', w: 3, kind: 'pen' },
    { color: '#f5d90a', w: 18, kind: 'highlighter' },
  ],
  recent: [],
  stabiliser: 0.35,
  snap: true,
  palm: true,
  leftHanded: false,
  voiceLang: 'en',
  highContrast: false,
  grid: 0,
};

export default function board(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const L4 = `${S}/l4`;
  const listeners = new Map();
  const ctl = {
    c,
    tools: {},
    tool: 'select',
    style: {
      color: '#14201c',
      w: 3,
      fill: 'none',
      dash: '',
      shape: 'line',
      hlColor: '#f5d90a',
      hlWidth: 18,
      eraser: 18,
      eraseMode: 'part',
      fontSize: 28,
      bold: false,
      italic: false,
      under: false,
      bullet: false,
      font: 'sans',
      symbolSize: 100,
      laserColor: '#e0301e',
      connectHead: 'end',
    },
    prefs: { ...DEFAULT_PREFS },
    lasers: new Map(),
    cursors: new Map(),
    ghosts: new Map(),
    panels: new Map(),
    showFrame: true,
    on: (ev, fn) => (listeners.get(ev) || listeners.set(ev, new Set()).get(ev)).add(fn),
    emit: (ev, d) => listeners.get(ev)?.forEach(fn => fn(d)),
    toast: (m, tone = 'info') => toast(lt(m), { tone }),
  };
  ctl.canvas = h('canvas', {
    class: 'bd-canvas',
    tabindex: '-1',
    'aria-label': lt('Whiteboard. Drawn by the trainer and, when allowed, by learners.'),
    role: 'img',
  });
  const hint = h('div', { class: 'bd-hintbar', role: 'status', 'aria-live': 'polite' });
  ctl.hint = s => (hint.textContent = s ? lt(s) : '');
  ctl.wrap = h('div', { class: 'bd-wrap', tabindex: '0' });
  ctl.store = createStore({
    api: c.api,
    sid: c.sid,
    me: c.me,
    isStaff: c.isStaff,
    onToast: (m, tone) => ctl.toast(m, tone),
  });
  setResolver(id => ctl.store.get(id) || null);
  ctl.pickAt = p => pick(ctl.store.st.scene, p, 6 / ctl.view.z);
  ctl.nameOf = uid => c.roster?.find?.(m => m.userId === uid)?.displayName || null;
  ctl.hasClip = () => true;

  // ---- tools and style
  ctl.canUseTool = name => {
    if (c.isStaff) return true;
    const st = ctl.store.st;
    if (['hand', 'measure', 'select', 'lasso', 'spotlight'].includes(name)) return name !== 'spotlight';
    if (name === 'sticky') return true;
    if (name === 'laser') return false;
    return st.canDraw;
  };
  ctl.denied = name =>
    ctl.toast(
      name === 'pen' || name === 'highlighter' || name === 'eraser'
        ? 'The board is not open for you yet. Press “Ask for a turn”.'
        : 'You cannot do that right now.',
      'info',
    );
  ctl.setTool = name => {
    if (ctl.tool !== name) ctl.tools[ctl.tool]?.cancel?.();
    if (!ctl.canUseTool(name) && name !== 'select') {
      ctl.denied(name);
      return;
    }
    ctl.tool = name;
    ctl.canvas.style.cursor = ctl.tools[name]?.cursor || 'default';
    if (name !== 'select' && name !== 'lasso') ctl.setSelection([], { silent: true });
    ctl.preview = null;
    ctl.requestDraw();
    ctl.emit('tool', name);
    ctl.emit('selection');
  };
  ctl.setColor = col => {
    if (ctl.tool === 'highlighter') ctl.style.hlColor = col;
    else ctl.style.color = col;
    if (ctl.selection.size) ctl.act.style({ color: col });
    ctl.prefs.recent = [col, ...ctl.prefs.recent.filter(x => x !== col)].slice(0, 12);
    ctl.emit('style');
  };
  ctl.setWidth = w => {
    ctl.style.w = w;
    if (ctl.selection.size) ctl.act.style({ w });
    ctl.emit('style');
  };
  ctl.savePrefs = async patch => {
    Object.assign(ctl.prefs, patch);
    ctl.emit('style');
    try {
      await c.api.put('/api/v1/l4/prefs', patch);
    } catch {
      /* settings are kept for this visit even if they could not be saved */
    }
  };

  // ---- build the pieces
  createView(ctl);
  createSelection(ctl);
  createDrawTools(ctl);
  createMiscTools(ctl);
  ctl.tools.connect = connectTool(ctl);
  createInput(ctl);
  setupFollow(ctl);

  // ---- actions behind the buttons
  const gotoId = async id => {
    if (id === ctl.store.st.page) return;
    if (c.isStaff) await c.api.post(`${S}/wb/goto`, { page: id }).catch(e => ctl.toast(e.plain, 'error'));
    else await ctl.store.load(id);
  };
  ctl.gotoPageId = gotoId;
  ctl.gotoPage = dir => {
    const st = ctl.store.st;
    const i = st.pages.findIndex(p => p.id === st.page);
    const n = dir === 'next' ? i + 1 : i - 1;
    if (st.pages[n]) gotoId(st.pages[n].id);
    else if (dir === 'next' && c.isStaff) newPage();
  };
  const newPage = () => c.api.post(`${L4}/pages`, {}).catch(e => ctl.toast(e.plain, 'error'));
  const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true, 'aria-hidden': 'true' });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (f) ctl.addPicture(f).catch(e => ctl.toast(e.plain || e.message, 'error'));
  });
  const alignMenu = () => {
    const P = panel(ctl, { id: 'align', title: 'Line them up' });
    const b = (l, f) => textBtn(l, f);
    P.body.append(
      h(
        'div',
        { class: 'bd-chips' },
        b('Left', () => ctl.act.align('left')),
        b('Centre', () => ctl.act.align('centre')),
        b('Right', () => ctl.act.align('right')),
        b('Top', () => ctl.act.align('top')),
        b('Middle', () => ctl.act.align('middle')),
        b('Bottom', () => ctl.act.align('bottom')),
      ),
      h(
        'div',
        { class: 'bd-chips' },
        b('Space evenly across', () => ctl.act.distribute('h')),
        b('Space evenly down', () => ctl.act.distribute('v')),
      ),
    );
  };
  const act = {
    diagrams: () => openDiagram(ctl),
    makeAccurate: () => makeAccurate(ctl),
    editDiagram: o => {
      const bb = boundsOfMany([o]);
      openDiagram(ctl, {
        kind: o.k,
        shape: o.shape,
        dims: o.dims,
        view: o.view,
        unit: o.unit,
        labels: o.labels,
        replace: [o.id],
        box: bb,
      });
    },
    graph: () => insertGraph(ctl),
    formula: () => insertFormula(ctl),
    table: () => insertTable(ctl),
    chart: () => insertChart(ctl),
    code: () => insertCode(ctl),
    mind: () => insertMind(ctl),
    symbols: () => openSymbols(ctl),
    image: () => fileInput.click(),
    instrument: k => insertInstrument(ctl, k),
    voice: () => ctl.voice.toggle(),
    spotlight: () => startSpotlight(ctl),
    timer: () => openTimer(ctl),
    picker: () => openPicker(ctl),
    turns: () => openTurns(ctl),
    askTurn: async () => {
      try {
        const r = await c.api.post(`${L4}/turn/request`, {});
        ctl.toast(
          r.queued
            ? `You are in line (number ${r.position}). The trainer will give you a turn.`
            : 'You can already draw.',
          'success',
        );
      } catch (e) {
        ctl.toast(e.plain, 'error');
      }
    },
    pages: () => openPages(ctl),
    newPage,
    history: () => openHistory(ctl),
    library: () => openLibrary(ctl),
    export: () => openExport(ctl),
    settings: () => openSettings(ctl),
    help: () => openHelp(ctl),
    palette: () => openPalette(ctl, paletteActions()),
    alignMenu,
    saveSel: () => saveSelectionToLibrary(ctl),
    handwriting: () => handwritingToText(ctl),
  };
  const paletteActions = () => {
    const a = (label, run, words = '', key) => ({ label, run, words, key });
    const list = [
      a('Pen', () => ctl.setTool('pen'), 'draw write', 'P'),
      a('Highlighter', () => ctl.setTool('highlighter'), 'mark', 'H'),
      a('Eraser', () => ctl.setTool('eraser'), 'rub rubber', 'E'),
      a('Shapes', () => ctl.setTool('shape'), 'box circle line arrow triangle', 'S'),
      a('Text', () => ctl.setTool('text'), 'type', 'T'),
      a('Sticky note', () => ctl.setTool('sticky'), 'note', 'N'),
      a('Select and move', () => ctl.setTool('select'), 'pick', 'V'),
      a('Lasso', () => ctl.setTool('lasso'), 'select around'),
      a('Measure', () => ctl.setTool('measure'), 'length angle', 'M'),
      a('Dimension line', () => ctl.setTool('dim'), 'measure drawing', 'D'),
      a('Undo', () => ctl.store.undo(), 'back', 'Ctrl+Z'),
      a('Redo', () => ctl.store.redo(), 'forward', 'Ctrl+Shift+Z'),
      a('Fit the page', () => ctl.fitFrame(), 'zoom reset', '0'),
      a('Fit everything', () => ctl.fitContent(), 'zoom all', '1'),
      a(
        'Symbols: circuits, gates, flowchart, lab glass',
        act.symbols,
        'resistor battery switch beaker flask and or not gate',
      ),
      a('Ruler', () => act.instrument('ruler'), 'straight'),
      a('Protractor', () => act.instrument('protractor'), 'angle'),
      a('Set square', () => act.instrument('setsq'), 'triangle'),
      a('Page settings: paper, scale, notes', act.pages, 'background grid graph paper lined dark'),
      a('Shortcuts and tips', act.help, 'help keys'),
      a('My board settings', act.settings, 'preferences pen steady left hand'),
      a('Download the board', act.export, 'pdf svg png save print'),
    ];
    if (c.isStaff)
      list.push(
        a(
          'Diagrams with real measurements',
          act.diagrams,
          'cube cuboid cylinder cone sphere pyramid prism triangle rectangle circle volume area',
        ),
        a('Make accurate (selected sketch)', act.makeAccurate, 'tidy scale draw properly'),
        a('Graph a function', act.graph, 'plot parabola line sine'),
        a('Formula', act.formula, 'equation maths'),
        a('Table', act.table, 'grid rows columns'),
        a('Chart', act.chart, 'bar pie line'),
        a('Add a picture', act.image, 'photo image'),
        a('Code block', act.code, 'program'),
        a('Mind map', act.mind, 'brainstorm'),
        a('Speak to the board', act.voice, 'dictate microphone write', 'Ctrl+Shift+M'),
        a('Laser pointer', () => ctl.setTool('laser'), 'point', 'X'),
        a('Spotlight', act.spotlight, 'focus dim'),
        a('Timer', act.timer, 'countdown stopwatch minutes'),
        a('Pick a learner / make groups', act.picker, 'random who answers teams'),
        a('Learners at the board', act.turns, 'turn permission'),
        a('New blank page', newPage, 'add slide'),
        a('Replay and saved copies', act.history, 'history restore undo clear'),
        a('My saved diagrams', act.library, 'reuse'),
      );
    else list.push(a('Ask for a turn', act.askTurn, 'hand raise draw'));
    return list;
  };
  ctl.on('edit', o => openEditor(ctl, o));
  ctl.on('palette', act.palette);
  ctl.on('help', act.help);

  const tb = buildToolbar(ctl, act);
  ctl.voice = createVoice(ctl);
  const mic = typeof window !== 'undefined';
  void mic;

  // ---- export a page as a picture
  ctl.exportCanvas = () => {
    const objs = objectsOf(ctl.store.st.scene).filter(o => !o.hidden);
    let box = { x: 0, y: 0, w: FRAME.w, h: FRAME.h };
    if (objs.length) {
      const b = boundsOfMany(objs);
      if (b.x < -10 || b.y < -10 || b.x2 > FRAME.w + 10 || b.y2 > FRAME.h + 10) {
        const x = Math.min(0, b.x - 24),
          y = Math.min(0, b.y - 24),
          x2 = Math.max(FRAME.w, b.x2 + 24),
          y2 = Math.max(FRAME.h, b.y2 + 24);
        box = { x, y, w: x2 - x, h: y2 - y };
      }
    }
    const k = Math.min(2, 2400 / box.w);
    const cv = document.createElement('canvas');
    cv.width = Math.round(box.w * k);
    cv.height = Math.round(box.h * k);
    const g = cv.getContext('2d');
    const dark = !!ctl.store.st.meta.dark;
    g.fillStyle = dark ? '#16241f' : '#ffffff';
    g.fillRect(0, 0, cv.width, cv.height);
    g.scale(k, k);
    g.translate(-box.x, -box.y);
    paintBackground(g, ctl.store.st.meta.bg, { ...box, x2: box.x + box.w, y2: box.y + box.h }, dark, 1);
    for (const o of objs)
      for (const m of primsOf(o))
        paintPrim(g, m, { resolveImage: ctl.resolveImage, redraw: ctl.requestDraw });
    return cv;
  };

  // ---- live events from the room
  const staffOnlyNote = h('div', { class: 'bd-banner', hidden: true, role: 'status' });
  const refreshBanner = () => {
    const st = ctl.store.st;
    if (c.isStaff) return (staffOnlyNote.hidden = true);
    staffOnlyNote.hidden = st.canDraw;
    staffOnlyNote.textContent = st.canDraw
      ? ''
      : lt('You are watching. Press “Ask for a turn” to draw, or add a sticky note.');
  };
  const recompute = () => {
    const st = ctl.store.st;
    st.canDraw = c.isStaff || st.open || st.allow.includes(c.me.id);
    refreshBanner();
    ctl.emit('tool', ctl.tool);
  };
  ctl.store.subscribe(w => w === 'load' && refreshBanner());
  c.on('wb.op', d => ctl.store.onRemoteOp(d));
  // The trainer's page is the room's page: everyone (a second trainer too) moves when it changes.
  c.on('wb.page', d => {
    ctl.store
      .load(d.current)
      .then(() => ctl.emit('pages'))
      .catch(() => {});
  });
  c.on('wb.cleared', () => ctl.store.load(ctl.store.st.page).catch(() => {}));
  c.on('wb.permissions', d => {
    ctl.store.st.open = !!d.open;
    ctl.store.st.allow = d.allow || [];
    recompute();
  });
  c.on('wb.meta', d => {
    if (d.page === ctl.store.st.page) ctl.store.st.meta = { ...ctl.store.st.meta, ...d.meta };
    if (d.summary) ctl.store.st.pages = d.summary;
    ctl.store.notify('scene');
    ctl.emit('pages');
  });
  c.on('wb.meta.staff', d => {
    if (d.page === ctl.store.st.page) ctl.store.st.meta = { ...ctl.store.st.meta, ...d.meta };
  });
  c.on('wb.live', d => {
    if (d.by === c.me.id) return;
    if (d.type === 'laser') ctl.remoteLaser(d);
    else if (d.type === 'spot') {
      ctl.spot = d.off ? null : { x: d.x, y: d.y, w: d.w, h: d.h, page: d.page };
      ctl.requestDraw();
    } else if (d.type === 'view') ctl.applyTrainerView(d);
    else if (d.type === 'drag' && d.page === ctl.store.st.page) {
      for (const id of d.ids) {
        if (d.end) ctl.ghosts.delete(id);
        else ctl.ghosts.set(id, { dx: d.dx, dy: d.dy, rot: d.rot, sc: d.sc });
      }
      ctl.requestDraw();
    } else if (d.type === 'cursor') {
      ctl.cursors.set(d.by, { x: d.x, y: d.y, name: d.name, at: performance.now() });
      ctl.requestDraw();
    }
  });
  const beep = () => {
    try {
      const A = window.AudioContext || window.webkitAudioContext;
      const ac = new A();
      [0, 0.35, 0.7].forEach(dt => {
        const o = ac.createOscillator(),
          g = ac.createGain();
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, ac.currentTime + dt);
        g.gain.exponentialRampToValueAtTime(0.3, ac.currentTime + dt + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dt + 0.3);
        o.connect(g).connect(ac.destination);
        o.start(ac.currentTime + dt);
        o.stop(ac.currentTime + dt + 0.32);
      });
      setTimeout(() => ac.close(), 1500);
    } catch {
      /* no audio available */
    }
  };
  c.on('wb.timer.done', d => {
    beep();
    ctl.toast(d.label ? `Time is up: ${d.label}` : 'Time is up.', 'info');
    ctl.requestDraw();
  });
  const banner = (text, ms = 7000) => {
    const el = h('div', { class: 'bd-bigpick', role: 'status' }, text);
    ctl.wrap.append(el);
    setTimeout(() => el.remove(), ms);
  };
  c.on('wb.pick', d => banner(`${d.names.join(', ')}`));
  c.on('wb.groups', d => {
    if (c.isStaff) return;
    const P = panel(ctl, { id: 'groups', title: 'Your groups' });
    P.body.append(
      ...d.groups.map(g =>
        h('div', { class: 'bd-group' }, h('strong', {}, g.name), h('div', {}, g.members.join(', '))),
      ),
    );
  });
  c.on(
    'wb.turn.granted',
    d =>
      d.userId === c.me.id &&
      (ctl.toast(
        `It is your turn to draw until ${new Date(d.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`,
        'success',
      ),
      recompute()),
  );
  c.on('wb.turn.ended', d => d.userId === c.me.id && ctl.toast('Your turn at the board has ended.', 'info'));
  c.on('wb.turn.queue', () => ctl.emit('turn-queue'));
  c.on('stream.connected', () => {
    ctl.store.resync();
    ctl.loadTrainerView();
  });

  // ---- put it together
  const status = h('div', { class: 'bd-status' }, hint);
  ctl.wrap.append(ctl.canvas, tb.sel, staffOnlyNote, fileInput);
  const root = h(
    'div',
    { class: ['bd-root', ctl.prefs.leftHanded && 'lefty'] },
    tb.top,
    h('div', { class: 'bd-main' }, tb.left, h('div', { class: 'bd-stage' }, tb.style, ctl.wrap, status)),
  );
  ctl.on('style', () => root.classList.toggle('lefty', !!ctl.prefs.leftHanded));
  ctl.on('style', () => root.classList.toggle('contrast', !!ctl.prefs.highContrast));
  let started = false;
  async function start() {
    if (started) return ctl.store.load(ctl.store.st.page);
    started = true;
    try {
      const [{ now }, pr] = await Promise.all([
        c.api.get('/api/v1/l4/clock'),
        c.api.get('/api/v1/l4/prefs').catch(() => null),
      ]);
      clock.offset = now - Date.now();
      if (pr?.prefs) Object.assign(ctl.prefs, pr.prefs);
      const fav = ctl.prefs.pens?.find(p => p.kind === 'pen');
      if (fav) (ctl.style.color = fav.color), (ctl.style.w = fav.w);
    } catch {
      /* settings and the clock are optional at start */
    }
    await ctl.store.load();
    recompute();
    ctl.fitFrame();
    ctl.loadTrainerView();
    ctl.emit('style');
    ctl.setTool(c.isStaff ? 'pen' : 'select');
  }
  return {
    id: 'board',
    title: t('room.tab.board'),
    el: root,
    ctl,
    start: () => start().catch(e => ctl.toast(e.plain || 'The board could not open.', 'error')),
    shown: () => {
      ctl.requestDraw();
      ctl.store.resync();
    },
    destroy: () => {
      ctl.voice?.destroy();
      ctl.destroyView?.();
      ctl.destroyInput?.();
      ctl.releaseImages?.();
      closeAllPanels(ctl);
    },
  };
}
