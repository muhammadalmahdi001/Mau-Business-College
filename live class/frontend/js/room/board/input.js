// Pointer and keyboard routing: mouse, pen and touch, with palm rejection, stylus eraser button, pinch to zoom, two-finger pan,
// wheel pan and zoom, space-drag pan, and the keyboard shortcuts of a drawing board.
import * as V from './lib/vec.js';

export const SHORTCUTS = [
  ['V', 'Select'],
  ['L', 'Lasso'],
  ['P', 'Pen'],
  ['H', 'Highlighter'],
  ['E', 'Eraser'],
  ['S', 'Shapes'],
  ['T', 'Text'],
  ['N', 'Sticky note'],
  ['M', 'Measure'],
  ['D', 'Dimension line'],
  ['X', 'Laser pointer'],
  ['Space (hold)', 'Move the board'],
  ['Ctrl+Z', 'Undo'],
  ['Ctrl+Shift+Z', 'Redo'],
  ['Ctrl+C / X / V', 'Copy, cut, paste'],
  ['Ctrl+D', 'Duplicate'],
  ['Ctrl+G', 'Group'],
  ['Ctrl+Shift+G', 'Ungroup'],
  ['Ctrl+A', 'Select all'],
  ['Delete', 'Delete'],
  ['Arrows', 'Nudge (Shift = bigger steps)'],
  ['[  ]', 'Thinner, thicker'],
  ['+  -', 'Zoom'],
  ['0', 'Fit the page'],
  ['1', 'Fit everything'],
  ['Ctrl+K', 'Find a tool or action'],
  ['Ctrl+Shift+M', 'Start / stop speaking to the board'],
];

export function createInput(ctl) {
  const { canvas } = ctl;
  const pointers = new Map();
  let active = null, // { tool, id }
    lastPen = 0,
    space = false,
    pinch = null,
    temp = null;
  canvas.style.touchAction = 'none';

  const toolObj = name => ctl.tools[name] || ctl.tools.select;
  const coalesced = e => (e.getCoalescedEvents ? e.getCoalescedEvents().map(c => ctl.toWorld(c)) : []);

  canvas.addEventListener('pointerdown', e => {
    ctl.closeEditor?.(true);
    canvas.focus({ preventScroll: true });
    if (e.pointerType === 'pen') lastPen = performance.now();
    if (
      e.pointerType === 'touch' &&
      ctl.prefs?.palm !== false &&
      performance.now() - lastPen < 2500 &&
      pointers.size === 0
    )
      return; // a resting palm
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    const touches = [...pointers.values()].filter(p => p.type === 'touch');
    if (touches.length >= 2) {
      // second finger: whatever was being drawn is cancelled and the fingers move and zoom the board
      if (active) {
        toolObj(active.tool).cancel?.();
        active = null;
      }
      const [a, b] = touches;
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    let name = ctl.tool;
    const p = ctl.toWorld(e);
    if (e.button === 1 || space) name = 'hand';
    else if (e.pointerType === 'pen' && (e.buttons & 32 || e.button === 5))
      name = 'eraser'; // the eraser end of a stylus
    else if (e.pointerType === 'pen' && e.buttons & 2 && ctl.tool === 'pen') name = 'select';
    if (!ctl.canUseTool(name)) {
      ctl.denied?.(name);
      return;
    }
    temp = name !== ctl.tool ? name : null;
    active = { tool: name, id: e.pointerId };
    toolObj(name).down?.(e, p);
    if (name === 'hand') canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', e => {
    const rec = pointers.get(e.pointerId);
    if (rec) {
      rec.x = e.clientX;
      rec.y = e.clientY;
    }
    const touches = [...pointers.values()].filter(p => p.type === 'touch');
    if (pinch && touches.length >= 2) {
      const [a, b] = touches;
      const d = Math.hypot(a.x - b.x, a.y - b.y),
        cx = (a.x + b.x) / 2,
        cy = (a.y + b.y) / 2;
      const r = canvas.getBoundingClientRect();
      ctl.panBy(cx - pinch.cx, cy - pinch.cy);
      if (pinch.d > 0) ctl.zoomAt(d / pinch.d, cx - r.left, cy - r.top);
      pinch = { d, cx, cy };
      return;
    }
    const p = ctl.toWorld(e);
    if (active && active.id === e.pointerId) toolObj(active.tool).move?.(e, p, coalesced(e));
    else if (!active) {
      toolObj(ctl.tool).hover?.(p, e);
      ctl.pointerMoved?.(p);
    }
  });
  const end = e => {
    pointers.delete(e.pointerId);
    if (pinch && [...pointers.values()].filter(p => p.type === 'touch').length < 2) pinch = null;
    if (active && active.id === e.pointerId) {
      const name = active.tool;
      active = null;
      toolObj(name).up?.(e, ctl.toWorld(e));
      canvas.style.cursor = toolObj(ctl.tool).cursor || 'default';
      if (temp) temp = null;
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', e => {
    if (active && active.id === e.pointerId) {
      toolObj(active.tool).cancel?.();
      active = null;
    }
    pointers.delete(e.pointerId);
  });
  canvas.addEventListener('pointerleave', () => {
    if (!active) toolObj(ctl.tool).leave?.();
  });
  canvas.addEventListener('dblclick', e => toolObj('select').dbl?.(e, ctl.toWorld(e)));
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey)
        ctl.zoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top);
      else if (e.shiftKey) ctl.panBy(-e.deltaY, 0);
      else ctl.panBy(-e.deltaX, -e.deltaY);
    },
    { passive: false },
  );
  // drop a picture on the board
  canvas.addEventListener('dragover', e => e.preventDefault());
  canvas.addEventListener('drop', async e => {
    e.preventDefault();
    const f = [...(e.dataTransfer?.files || [])].find(x => x.type.startsWith('image/'));
    if (f && ctl.canUseTool('select') && ctl.c.isStaff)
      ctl.addPicture(f, ctl.toWorld(e)).catch(err => ctl.toast(err.plain || err.message, 'error'));
  });
  canvas.addEventListener('paste', async e => {
    const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/'));
    if (f && ctl.c.isStaff) {
      e.preventDefault();
      ctl.addPicture(f).catch(err => ctl.toast(err.plain || err.message, 'error'));
    }
  });

  const typing = e =>
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName) || e.target?.isContentEditable;
  const keys = {
    v: 'select',
    l: 'lasso',
    p: 'pen',
    h: 'highlighter',
    e: 'eraser',
    s: 'shape',
    t: 'text',
    n: 'sticky',
    m: 'measure',
    d: 'dim',
    x: 'laser',
  };
  function onKey(e) {
    if (typing(e) || ctl.editing) return;
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (k === ' ' && !mod) {
      if (!space) {
        space = true;
        canvas.style.cursor = 'grab';
      }
      e.preventDefault();
      return;
    }
    if (mod && k === 'z') {
      e.preventDefault();
      (e.shiftKey ? ctl.store.redo() : ctl.store.undo()) || ctl.hint?.('Nothing to undo');
    } else if (mod && k === 'y') {
      e.preventDefault();
      ctl.store.redo();
    } else if (mod && k === 'c') ctl.act.copy() && e.preventDefault();
    else if (mod && k === 'x') {
      e.preventDefault();
      ctl.act.cut();
    } else if (mod && k === 'v') {
      /* the paste event handles pictures; plain objects are pasted here */
      if (ctl.hasClip?.()) {
        e.preventDefault();
        ctl.act.paste();
      }
    } else if (mod && k === 'd') {
      e.preventDefault();
      ctl.act.duplicate();
    } else if (mod && k === 'g') {
      e.preventDefault();
      e.shiftKey ? ctl.act.ungroup() : ctl.act.group();
    } else if (mod && k === 'a') {
      e.preventDefault();
      ctl.setTool('select');
      ctl.setSelection(ctl.store.objects().map(o => o.id));
    } else if (mod && k === 'k') {
      e.preventDefault();
      ctl.emit('palette');
    } else if (mod && e.shiftKey && k === 'm') {
      e.preventDefault();
      ctl.emit('voice-toggle');
    } else if (k === 'delete' || k === 'backspace') {
      if (ctl.selection.size) {
        e.preventDefault();
        ctl.act.delete();
      }
    } else if (k === 'escape') {
      ctl.tools[ctl.tool]?.cancel?.();
      ctl.setSelection([]);
      if (ctl.tool !== 'select') ctl.setTool('select');
    } else if (k.startsWith('arrow') && ctl.selection.size) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      ctl.act.nudge(
        k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0,
        k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0,
      );
    } else if (!mod && keys[k]) {
      if (keys[k] === 'laser' && !ctl.c.isStaff) return;
      ctl.setTool(keys[k]);
    } else if (k === '[' || k === ']') {
      ctl.setWidth(V.clamp(ctl.style.w + (k === ']' ? 1 : -1), 1, 24));
    } else if (k === '+' || k === '=') {
      const { w, h } = ctl.size();
      ctl.zoomAt(1.2, w / 2, h / 2);
    } else if (k === '-') {
      const { w, h } = ctl.size();
      ctl.zoomAt(1 / 1.2, w / 2, h / 2);
    } else if (k === '0') ctl.fitFrame();
    else if (k === '1') ctl.fitContent();
    else if (k === '?') ctl.emit('help');
  }
  function onKeyUp(e) {
    if (e.key === ' ') {
      space = false;
      canvas.style.cursor = toolObj(ctl.tool).cursor || 'default';
    }
  }
  ctl.wrap.addEventListener('keydown', onKey);
  ctl.wrap.addEventListener('keyup', onKeyUp);
  ctl.destroyInput = () => {
    ctl.wrap.removeEventListener('keydown', onKey);
    ctl.wrap.removeEventListener('keyup', onKeyUp);
  };
}
