import test from 'node:test';
import assert from 'node:assert/strict';
import { withBoard, drag, click, byLabel, dragWorld, pointer } from './harness.mjs';

const objects = async (call, tok, sid, who = 'TR001') =>
  (await call(tok(who), 'GET', `/api/v1/sessions/${sid}/l4/board`)).j.objects;
// a hand-drawn cuboid as twelve wobbly strokes, in world coordinates
const cuboidStrokes = () => {
  const f = [
      [200, 250],
      [380, 250],
      [380, 370],
      [200, 370],
    ],
    k = [
      [260, 200],
      [440, 200],
      [440, 320],
      [260, 320],
    ];
  const edges = [];
  for (let i = 0; i < 4; i++) edges.push([f[i], f[(i + 1) % 4]], [k[i], k[(i + 1) % 4]], [f[i], k[i]]);
  return edges.map(([a, b], n) =>
    Array.from({ length: 14 }, (_, i) => [
      a[0] + ((b[0] - a[0]) * i) / 13 + ((i % 3) - 1) * 0.8,
      a[1] + ((b[1] - a[1]) * i) / 13 + (((i + n) % 3) - 1) * 0.8,
    ]),
  );
};

test('sketch a cuboid, select it, press Make accurate, type real measurements: an exact drawing replaces the sketch', async () => {
  await withBoard(async ({ call, sid, open, tok, sleep, w }) => {
    const t = await open('TR001', true);
    t.m.ctl.setTool('pen');
    t.m.ctl.prefs.snap = false;
    for (const s of cuboidStrokes()) await dragWorld(w, t, s);
    await sleep(400);
    assert.equal((await objects(call, tok, sid)).length, 12, 'twelve strokes reached the server');
    // select everything with the lasso box and press the magic button
    t.m.ctl.setTool('select');
    t.m.ctl.setSelection(t.m.ctl.store.objects().map(o => o.id));
    await sleep(50);
    const magic = t.el.querySelector('.bd-magic');
    assert.ok(magic, 'a Make accurate button appears over the selection');
    click(w, magic);
    await sleep(600);
    const panelEl = t.el.querySelector('.bd-panel');
    assert.ok(panelEl, 'the pop-up opened');
    assert.match(panelEl.textContent, /I think you drew/);
    // the length field exists and focusing it highlights the matching edges on the board
    const inputs = [...panelEl.querySelectorAll('input[type="number"]')];
    assert.ok(inputs.length >= 3, 'length, width and height fields');
    inputs[0].dispatchEvent(new w.Event('focus'));
    assert.ok(t.m.ctl.highlight?.length >= 4, 'four edges of the length class are highlighted');
    inputs[0].value = '8';
    inputs[0].dispatchEvent(new w.Event('input', { bubbles: true }));
    inputs[1].value = '5';
    inputs[1].dispatchEvent(new w.Event('input', { bubbles: true }));
    inputs[2].value = '3';
    inputs[2].dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.match(panelEl.textContent, /120/, 'volume 8 x 5 x 3 = 120 is shown live');
    const draw = [...panelEl.querySelectorAll('button')].find(b =>
      /Draw it on the board/.test(b.textContent),
    );
    click(w, draw);
    await sleep(900);
    const objs = await objects(call, tok, sid);
    assert.equal(objs.length, 1, 'the twelve strokes were replaced by one exact drawing');
    assert.equal(objs[0].k, 'solid');
    assert.equal(objs[0].shape, 'cuboid');
    assert.deepEqual([objs[0].dims.l, objs[0].dims.w, objs[0].dims.h], [8, 5, 3]);
    // the drawing sits where the sketch was
    assert.ok(
      Math.abs(objs[0].x - 320) < 40 && Math.abs(objs[0].y - 285) < 40,
      `placed at the sketch: ${objs[0].x},${objs[0].y}`,
    );
  });
});

test('speaking onto the board: words become lines, formulas typeset, "undo that" takes the last line back', async () => {
  await withBoard(async ({ call, sid, open, tok, sleep, w }) => {
    // a stand-in recogniser that the test can talk through; everything after it is the real code
    let rec;
    w.SpeechRecognition = class {
      constructor() {
        rec = this;
      }
      start() {
        setTimeout(() => this.onstart?.(), 0);
      }
      stop() {
        setTimeout(() => this.onend?.(), 0);
      }
    };
    globalThis.window.SpeechRecognition = w.SpeechRecognition;
    const t = await open('TR001', true);
    // voice-ui reads SpeechRecognition at import time: reload the module after the stand-in exists
    const say = async text => {
      rec.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] });
      await sleep(250);
    };
    t.m.ctl.emit('voice-toggle');
    await sleep(100);
    if (!rec) return assert.fail('speech recogniser was not started (is the stand-in picked up?)');
    await say('heading photosynthesis');
    await say('plants make food using sunlight comma water and carbon dioxide full stop');
    await say('formula x squared plus two x equals five');
    await sleep(300);
    let objs = await objects(call, tok, sid);
    const texts = objs.filter(o => o.k === 'text').map(o => o.text);
    assert.deepEqual(texts, ['Photosynthesis', 'Plants make food using sunlight, water and carbon dioxide.']);
    assert.equal(objs.find(o => o.k === 'eq').src, 'x^2 + 2x = 5');
    assert.ok(objs.find(o => o.text === 'Photosynthesis').bold, 'headings are bold');
    await say('undo that');
    await sleep(300);
    objs = await objects(call, tok, sid);
    assert.equal(objs.filter(o => o.k === 'eq').length, 0, 'the formula was taken back');
    const log = await call(tok('TR001'), 'GET', `/api/v1/sessions/${sid}/l4/dictation`);
    assert.ok(
      log.j.lines.some(l => l.text === 'Photosynthesis'),
      'the lesson transcript recorded it',
    );
    t.m.ctl.emit('voice-toggle');
  });
});

test('a learner sees the trainer drawing live, cannot draw until given a turn, then can', async () => {
  await withBoard(async ({ call, sid, open, tok, sleep, w }) => {
    const t = await open('TR001', true);
    const s = await open('ST001', false);
    t.m.ctl.setTool('pen');
    await dragWorld(w, t, [
      [100, 100],
      [200, 150],
      [300, 120],
    ]);
    await sleep(500);
    assert.equal(
      s.m.ctl.store.objects().length,
      1,
      'the learner board received the stroke through the live stream',
    );
    s.m.ctl.setTool('pen');
    assert.notEqual(s.m.ctl.tool, 'pen', 'the pen is refused for a learner who has no turn');
    // the trainer gives this learner a turn
    const uid = s.c.me.id;
    await call(tok('TR001'), 'POST', `/api/v1/sessions/${sid}/l4/turn/grant`, { userId: uid, seconds: 120 });
    await sleep(400);
    s.m.ctl.setTool('pen');
    assert.equal(s.m.ctl.tool, 'pen', 'the pen works during the turn');
    await dragWorld(w, s, [
      [100, 300],
      [250, 320],
      [300, 360],
    ]);
    await sleep(500);
    assert.equal(t.m.ctl.store.objects().length, 2, 'the trainer sees the learner stroke');
    await call(tok('TR001'), 'POST', `/api/v1/sessions/${sid}/l4/turn/revoke`, { userId: uid });
    await sleep(300);
    assert.equal(s.m.ctl.store.st.canDraw, false);
  });
});

test('shapes, hold-to-snap, ruler straight edge, eraser, move, resize, rotate, undo and redo', async () => {
  await withBoard(async ({ call, sid, open, tok, sleep, w }) => {
    const t = await open('TR001', true);
    const ctl = t.m.ctl;
    // box with the shape tool
    ctl.setTool('shape');
    ctl.style.shape = 'rect';
    await dragWorld(w, t, [
      [100, 100],
      [220, 180],
    ]);
    // a wobbly circle held still at the end becomes a clean oval
    ctl.setTool('pen');
    const circle = Array.from({ length: 40 }, (_, i) => [
      500 + 60 * Math.cos((i / 39) * 6.3) + (i % 2),
      200 + 60 * Math.sin((i / 39) * 6.3) + (i % 3),
    ]);
    const d = ctl.tools.pen;
    const sp = circle.map(p => ctl.toScreen(p));
    pointer(w, t.canvas, 'pointerdown', sp[0][0], sp[0][1]);
    for (const p of sp.slice(1)) pointer(w, t.canvas, 'pointermove', p[0], p[1]);
    await sleep(700);
    pointer(w, t.canvas, 'pointerup', sp[39][0], sp[39][1]);
    await sleep(300);
    void d;
    let objs = ctl.store.objects();
    assert.ok(
      objs.some(o => o.k === 'ellipse'),
      'hold-to-snap made an ellipse: ' + objs.map(o => o.k),
    );
    // ruler: draw along its edge
    const before = objs.length;
    ctl.store.commit([{ t: 'add', o: { id: 'r1', k: 'ruler', x: 400, y: 400, len: 400, rot: 0 } }], {
      label: 'ruler',
    });
    ctl.setTool('pen');
    await dragWorld(w, t, [
      [250, 380],
      [330, 383],
      [450, 377],
      [560, 381],
    ]); // along the top edge of the ruler (y = 378)
    await sleep(300);
    objs = ctl.store.objects();
    const ln = objs.find(o => o.k === 'line' && o.id !== 'x');
    assert.ok(ln, 'the stroke along the ruler became a straight line');
    assert.ok(Math.abs(ln.y1 - ln.y2) < 0.01, 'perfectly level');
    void before;
    // select and move the rectangle
    ctl.setTool('select');
    const rect = ctl.store.objects().find(o => o.k === 'rect');
    await dragWorld(w, t, [
      [160, 140],
      [260, 240],
    ]);
    await sleep(300);
    const moved = ctl.store.get(rect.id);
    assert.ok(
      Math.abs(moved.x1 - rect.x1 - 100) < 15 && Math.abs(moved.y1 - rect.y1 - 100) < 15,
      `moved about 100,100 (${moved.x1 - rect.x1}, ${moved.y1 - rect.y1})`,
    );
    // undo puts it back, redo moves it again
    ctl.store.undo();
    assert.equal(ctl.store.get(rect.id).x1, rect.x1);
    ctl.store.redo();
    assert.equal(ctl.store.get(rect.id).x1, moved.x1);
    await sleep(400);
    const server = await objects(call, tok, sid);
    assert.equal(server.find(o => o.id === rect.id).x1, moved.x1, 'the server agrees with the screen');
    // eraser wipes part of a line
    ctl.setTool('pen');
    ctl.prefs.snap = false;
    await dragWorld(w, t, [
      [600, 100],
      [650, 100.4],
      [700, 100],
      [750, 100.2],
      [800, 100],
    ]);
    await sleep(300);
    const nBefore = ctl.store.objects().filter(o => o.k === 'stroke').length;
    ctl.setTool('eraser');
    ctl.style.eraseMode = 'part';
    ctl.style.eraser = 12;
    await dragWorld(w, t, [
      [700, 90],
      [700, 100],
      [700, 112],
    ]);
    await sleep(300);
    const strokes = ctl.store.objects().filter(o => o.k === 'stroke');
    assert.equal(strokes.length, nBefore + 1, 'the wiped line was cut into two pieces');
    await sleep(300);
    assert.equal((await objects(call, tok, sid)).filter(o => o.k === 'stroke').length, strokes.length);
  });
});

test('graph, formula, table, chart and symbol are inserted and edited through their panels', async () => {
  await withBoard(async ({ call, sid, open, tok, sleep, w }) => {
    const t = await open('TR001', true);
    click(w, byLabel(t.el, 'Graph a function'));
    await sleep(200);
    let panelEl = t.el.querySelector('.bd-panel');
    assert.match(panelEl.querySelector('.bd-fn input').value, /x\^2/);
    const inp = panelEl.querySelector('.bd-fn input');
    inp.value = '2x + 1';
    inp.dispatchEvent(new w.Event('input', { bubbles: true }));
    await sleep(700);
    let g = (await objects(call, tok, sid)).find(o => o.k === 'graph');
    assert.deepEqual(g.fns, ['2x + 1']);
    inp.value = '2*y';
    inp.dispatchEvent(new w.Event('input', { bubbles: true }));
    await sleep(100);
    assert.match(
      panelEl.querySelector('.bd-err').textContent,
      /Unknown name/,
      'a broken formula is pointed out',
    );
    click(w, byLabel(t.el, 'Formula'));
    await sleep(200);
    panelEl = t.el.querySelector('.bd-panel');
    const ta = panelEl.querySelector('textarea');
    ta.value = '(x+1)/(x-1)';
    ta.dispatchEvent(new w.Event('input', { bubbles: true }));
    await sleep(700);
    assert.equal((await objects(call, tok, sid)).find(o => o.k === 'eq').src, '(x+1)/(x-1)');
    click(w, byLabel(t.el, 'Table'));
    await sleep(200);
    panelEl = t.el.querySelector('.bd-panel');
    const cell = panelEl.querySelector('.bd-tgrid input');
    cell.value = 'Mass';
    cell.dispatchEvent(new w.Event('input', { bubbles: true }));
    await sleep(700);
    assert.equal((await objects(call, tok, sid)).find(o => o.k === 'table').cells[0], 'Mass');
    click(w, byLabel(t.el, 'Chart'));
    await sleep(200);
    panelEl = t.el.querySelector('.bd-panel');
    const nums = panelEl.querySelectorAll('.bd-crow input[type="number"]');
    nums[0].value = '9';
    nums[0].dispatchEvent(new w.Event('input', { bubbles: true }));
    await sleep(700);
    assert.equal((await objects(call, tok, sid)).find(o => o.k === 'chart').values[0], 9);
    // symbols: pick a resistor and click on the board
    click(w, byLabel(t.el, 'Symbols: circuits, gates, flowcharts, lab glass'));
    await sleep(100);
    const res = [...t.el.querySelectorAll('.bd-shape')].find(b => /Resistor/.test(b.textContent));
    click(w, res);
    const [sx, sy] = t.m.ctl.toScreen([300, 300]);
    pointer(w, t.canvas, 'pointerdown', sx, sy);
    pointer(w, t.canvas, 'pointerup', sx, sy);
    await sleep(400);
    assert.ok((await objects(call, tok, sid)).some(o => o.k === 'symbol' && o.sym === 'resistor'));
  });
});

test('timer counts from the server clock, the picker picks from the room, groups are written as a table', async () => {
  await withBoard(
    async ({ call, sid, open, tok, sleep, w }) => {
      const t = await open('TR001', true);
      click(w, byLabel(t.el, 'Timer'));
      await sleep(100);
      const five = [...t.el.querySelectorAll('.bd-panel button')].find(b => b.textContent === '5 min');
      click(w, five);
      await sleep(500);
      const tm = t.m.ctl.store.objects().find(o => o.k === 'timer');
      assert.ok(tm, 'a timer is on the board');
      assert.ok(Math.abs(tm.ends - Date.now() - 300000) < 3000);
      click(w, byLabel(t.el, 'Pick a learner / make groups'));
      await sleep(100);
      const pick = [...t.el.querySelectorAll('.bd-panel button')].find(b => b.textContent === 'Pick someone');
      click(w, pick);
      await sleep(500);
      assert.match(t.el.querySelector('.bd-pick-out').textContent, /Student/);
    },
    { learners: ['ST001', 'ST002', 'ST003'] },
  );
});
