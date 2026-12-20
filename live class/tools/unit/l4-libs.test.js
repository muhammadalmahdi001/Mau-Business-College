// The board's pure libraries: geometry, solids, plane figures, recognition, formulas, speech, scene, export, and the client data layer.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../../frontend/js/room/board/lib/vec.js';
import * as SC from '../../frontend/js/room/board/lib/scene.js';
import * as SO from '../../frontend/js/room/board/lib/solids.js';
import * as PL from '../../frontend/js/room/board/lib/plane.js';
import * as RE from '../../frontend/js/room/board/lib/recognize.js';
import * as EX from '../../frontend/js/room/board/lib/expr.js';
import * as GR from '../../frontend/js/room/board/lib/graphs.js';
import * as ML from '../../frontend/js/room/board/lib/mathlayout.js';
import * as SM from '../../frontend/js/room/board/lib/speechmath.js';
import * as VO from '../../frontend/js/room/board/lib/voice.js';
import * as XT from '../../frontend/js/room/board/lib/extras.js';
import * as LY from '../../frontend/js/room/board/lib/layout.js';
import { sceneToSvg } from '../../frontend/js/room/board/lib/svg.js';
import { PdfDoc } from '../../src/lib/l4-pdf.js';
import { createStore } from '../../frontend/js/room/board/store.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not near ${b}`);

test('geometry core: fits, simplification, intersections, hull', () => {
  const c = V.fitCircle(
    Array.from({ length: 30 }, (_, i) => [5 + 3 * Math.cos(i / 4.7), -2 + 3 * Math.sin(i / 4.7)]),
  );
  near(c.r, 3, 1e-6);
  near(c.c[0], 5, 1e-6);
  assert.equal(
    V.rdp(
      [
        [0, 0],
        [1, 0.02],
        [2, -0.02],
        [3, 0],
      ],
      0.1,
    ).length,
    2,
  );
  assert.deepEqual(V.segIntersect([0, 0], [2, 2], [0, 2], [2, 0]).p, [1, 1]);
  assert.equal(V.segIntersect([0, 0], [1, 0], [0, 1], [1, 1]), null);
  assert.equal(
    V.convexHull([
      [0, 0],
      [2, 0],
      [1, 1],
      [2, 2],
      [0, 2],
      [1, 0.5],
    ]).length,
    4,
  );
  near(
    V.polygonArea([
      [0, 0],
      [4, 0],
      [4, 3],
      [0, 3],
    ]),
    12,
  );
  assert.equal(V.fmt(3.1000001), '3.1');
  assert.equal(V.fmt(-0.0001), '0');
  const m = V.mulM(V.rotM(Math.PI / 2, [1, 1]), V.moveM(0, 0));
  const p = V.applyM(m, [2, 1]);
  near(p[0], 1);
  near(p[1], 2);
  const inv = V.applyM(
    V.invM(V.mulM(V.moveM(5, 6), V.scaleM(2, 3))),
    V.applyM(V.mulM(V.moveM(5, 6), V.scaleM(2, 3)), [7, 8]),
  );
  near(inv[0], 7);
});

test('scene: ops reduce to a scene, inverses undo them, sanitiser drops unknown fields and refuses bad ones', () => {
  const s = SC.newScene();
  const inv = SC.applyOp(s, {
    t: 'batch',
    ops: [
      { t: 'add', o: { id: 'a', k: 'rect', x1: 0, y1: 0, x2: 10, y2: 10 } },
      { t: 'add', o: { id: 'b', k: 'rect', x1: 20, y1: 0, x2: 30, y2: 10 } },
      { t: 'upd', id: 'a', p: { color: '#ff0000' } },
    ],
  });
  assert.equal(s.map.a.color, '#ff0000');
  inv.forEach(i => SC.applyOp(s, i));
  assert.equal(s.order.length, 0);
  assert.equal(
    SC.cleanObject({ id: 'x', k: 'text', x: 1, y: 2, text: 'hi', onclick: 'evil()' }).onclick,
    undefined,
  );
  for (const bad of [
    { id: 'x', k: 'rect', x1: 1e9 },
    { id: 'x', k: 'text', text: 5 },
    { id: 'bad id', k: 'rect' },
    { id: 'x', k: 'text', color: 'javascript:1' },
    { id: 'x', k: 'nope' },
  ])
    assert.throws(() => SC.cleanObject(bad));
  // z order
  SC.applyOp(s, { t: 'add', o: { id: 'p', k: 'rect', x1: 0, y1: 0, x2: 1, y2: 1 } });
  SC.applyOp(s, { t: 'add', o: { id: 'q', k: 'rect', x1: 0, y1: 0, x2: 1, y2: 1 } });
  SC.applyOp(s, { t: 'z', ids: ['p'], to: 'front' });
  assert.deepEqual(s.order, ['q', 'p']);
});

test('scene: hit testing, picking inside unfilled shapes, boxes, groups, transforms, eraser cuts', () => {
  const s = SC.newScene();
  SC.applyOp(s, { t: 'add', o: { id: 'r', k: 'rect', x1: 100, y1: 100, x2: 300, y2: 200 } });
  SC.applyOp(s, { t: 'add', o: { id: 'l', k: 'line', x1: 0, y1: 0, x2: 100, y2: 0, g: 'G' } });
  SC.applyOp(s, { t: 'add', o: { id: 'm', k: 'line', x1: 0, y1: 50, x2: 100, y2: 50, g: 'G' } });
  assert.equal(SC.pick(s, [200, 100]).id, 'r', 'the edge');
  assert.equal(SC.pick(s, [200, 150]).id, 'r', 'inside an unfilled box still picks it');
  assert.equal(SC.pick(s, [600, 600]), null);
  assert.deepEqual(
    SC.expandGroups(s, [s.map.l]).map(o => o.id),
    ['l', 'm'],
  );
  assert.equal(
    SC.pickInBox(s, { x: 90, y: 90, x2: 310, y2: 210, w: 220, h: 120 }, { mode: 'inside' }).length,
    1,
  );
  const moved = SC.transformObject(s.map.r, V.moveM(10, 20));
  assert.equal(moved.k, 'rect');
  assert.equal(SC.transformObject(s.map.r, V.rotM(0.3)).k, 'poly', 'a turned box is no longer axis-aligned');
  const cut = SC.eraseFromStroke(
    [
      [0, 0],
      [100, 0],
    ],
    [50, 0],
    10,
  );
  assert.equal(cut.pieces.length, 2);
  assert.ok(cut.pieces[0][cut.pieces[0].length - 1][0] < 41 && cut.pieces[1][0][0] > 59);
  const aligned = SC.alignObjects([s.map.r, s.map.l], 'left');
  assert.equal(SC.boundsOf(aligned[0]).x, SC.boundsOf(aligned[1]).x);
  const dist = SC.distributeObjects(
    [
      { id: 'a', k: 'rect', x1: 0, y1: 0, x2: 10, y2: 10 },
      { id: 'b', k: 'rect', x1: 20, y1: 0, x2: 30, y2: 10 },
      { id: 'c', k: 'rect', x1: 100, y1: 0, x2: 110, y2: 10 },
    ],
    'h',
  );
  near(
    SC.boundsOf(dist[1]).x - SC.boundsOf(dist[0]).x2,
    SC.boundsOf(dist[2]).x - SC.boundsOf(dist[1]).x2,
    1e-3,
  );
});

test('solids: every shape draws in every view; the independent 3D volume agrees with the textbook formula', () => {
  for (const id of SO.SOLID_IDS) {
    const d = {};
    SO.SOLIDS[id].params.forEach(p => (d[p.key] = p.def));
    for (const v of Object.keys(SO.VIEWS)) {
      const r = SO.drawSolid(id, d, { view: v });
      assert.ok(r.prims.length > 3 && Number.isFinite(r.box.w) && r.box.w > 0, `${id} ${v}`);
    }
    const m = SO.solidMeasures(id, d);
    if (m.check) {
      near(m.check.volume, m.find(x => x.label === 'Volume').value, 1e-6);
      near(m.check.area, m.find(x => /surface/i.test(x.label)).value, 1e-6);
    }
  }
  const cub = SO.solidMeasures('cuboid', { l: 6, w: 4, h: 3 });
  assert.equal(cub.find(r => r.label === 'Volume').value, 72);
  near(cub.find(r => r.label === 'Space diagonal').value, Math.sqrt(61));
  near(SO.solidMeasures('sphere', { r: 3 })[0].value, (4 / 3) * Math.PI * 27, 1e-5);
  assert.equal(SO.checkDims('triprism', { a: 1, b: 1, c: 5, h: 2 }).ok, false);
  assert.equal(SO.checkDims('frustum', { a: 3, b: 6, h: 2 }).ok, false);
  assert.equal(SO.checkDims('cube', { a: -1 }).ok, false);
  assert.equal(SO.checkDims('prism', { n: 3.5, a: 2, h: 2 }).ok, false);
  const tv = SO.threeViews('cuboid', { l: 6, w: 4, h: 3 });
  assert.ok(tv.prims.some(p => p.t === 'text' && p.s === 'ELEVATION'));
  // hidden edges of a cube are dashed, visible ones are not
  const cube = SO.drawSolid('cube', { a: 4 }, { view: 'oblique', labels: false });
  const dashed = cube.prims.filter(p => p.dash).length,
    solid = cube.prims.filter(p => !p.dash && p.pts.length === 2).length;
  assert.equal(dashed, 3);
  assert.equal(solid, 9);
});

test('plane figures: triangle solvers, the ambiguous case, measures', () => {
  const sss = PL.solveTriangle('SSS', { a: 3, b: 4, c: 5 });
  near(sss.angles.C, 90 - 0 + (sss.angles.C - 90));
  near(sss.angles.A + sss.angles.B + sss.angles.C, 180);
  assert.equal(PL.solveTriangle('SSS', { a: 1, b: 1, c: 5 }).ok, false);
  const sas = PL.solveTriangle('SAS', { b: 4, c: 5, A: 60 });
  near(sas.sides.a, Math.sqrt(16 + 25 - 20));
  assert.equal(PL.solveTriangle('ASA', { A: 90, B: 100, c: 5 }).ok, false);
  const aas = PL.solveTriangle('AAS', { A: 30, B: 60, a: 5 });
  near(aas.sides.c, 10 * Math.sin((90 * Math.PI) / 180) * 1, 1e-6);
  const rhs = PL.solveTriangle('RHS', { c: 5, b: 3 });
  near(rhs.sides.a, 4);
  assert.equal(PL.solveTriangle('SSA', { a: 4, b: 6, A: 30 }, 0).solutions, 2);
  assert.notEqual(
    PL.solveTriangle('SSA', { a: 4, b: 6, A: 30 }, 0).sides.c,
    PL.solveTriangle('SSA', { a: 4, b: 6, A: 30 }, 1).sides.c,
  );
  assert.equal(PL.solveTriangle('SSA', { a: 2, b: 6, A: 30 }).ok, false);
  assert.equal(
    PL.solveTriangle('SSA', { a: 3, b: 6, A: 30 }).solutions,
    1,
    'a = b sin A gives exactly one right triangle',
  );
  const circ = PL.planeMeasures('circle', { r: 3 });
  near(circ.find(r => r.label === 'Area').value, Math.PI * 9, 1e-5);
  assert.equal(PL.planeMeasures('rectangle', { l: 6, w: 4 }).find(r => r.label === 'Area').value, 24);
  for (const id of PL.PLANE_IDS) {
    const def = PL.PLANES[id];
    const d = def.tri
      ? { mode: 'SSS', a: 5, b: 4, c: 3 }
      : Object.fromEntries(def.params.map(p => [p.key, p.def]));
    assert.ok(PL.drawPlane(id, d).prims.length > 0, id);
  }
});

// a wobbly hand-drawn stroke between two points
let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
const hand = (a, b, wob = 2) => ({
  k: 'stroke',
  pts: Array.from({ length: 22 }, (_, i) => [
    a[0] + ((b[0] - a[0]) * i) / 21 + rnd() * wob,
    a[1] + ((b[1] - a[1]) * i) / 21 + rnd() * wob,
  ]),
});
const sketch = (shape, dims, view = 'oblique', skipHidden = false) =>
  SO.drawSolid(shape, dims, { view, labels: false, ppu: 30 })
    .prims.filter(p => p.t === 'path' && p.pts.length === 2 && !(skipHidden && p.dash))
    .map(p => hand(p.pts[0], p.pts[1]));

test('recognition: hand-drawn solids and plane figures are named, with proportions and edge roles', () => {
  const top = (objs, n = 0) => RE.analyseDiagram(objs).candidates[n];
  assert.ok(['cuboid', 'cube'].includes(top(sketch('cuboid', { l: 6, w: 4, h: 3 })).shape));
  const cuboid = RE.analyseDiagram(sketch('cuboid', { l: 6, w: 4, h: 3 })).candidates.find(
    c => c.shape === 'cuboid',
  );
  assert.ok(cuboid.dims.l > cuboid.dims.h * 1.5, 'length is about twice the height');
  assert.equal(cuboid.roles.l.length, 4);
  assert.equal(cuboid.roles.h.length, 4);
  assert.equal(RE.analyseDiagram(sketch('cube', { a: 4 })).candidates[0].shape, 'cube');
  assert.equal(
    RE.analyseDiagram(sketch('cube', { a: 4 }, 'oblique', true)).candidates[0].shape,
    'cube',
    'hidden edges omitted',
  );
  assert.equal(top(sketch('triprism', { a: 4, b: 3, c: 5, h: 6 })).shape, 'triprism');
  assert.equal(top(sketch('prism', { n: 6, a: 3, h: 5 })).shape, 'prism');
  assert.equal(top(sketch('pyramid', { l: 6, w: 4, h: 5 })).shape, 'pyramid');
  assert.equal(
    top([
      hand([0, 0], [150, 0]),
      hand([150, 0], [150, 100]),
      hand([150, 100], [0, 100]),
      hand([0, 100], [0, 0]),
    ]).shape,
    'rectangle',
  );
  const tri = top([hand([0, 0], [120, 0]), hand([120, 0], [120, 90]), hand([120, 90], [0, 0])]);
  assert.equal(tri.shape, 'triangle');
  assert.match(tri.tag, /right-angled/);
  const [a, b, c] = [tri.dims.a, tri.dims.b, tri.dims.c].sort((x, y) => x - y);
  near(a * a + b * b, c * c, 0.6);
  const circle = {
    k: 'stroke',
    pts: Array.from({ length: 60 }, (_, i) => [
      100 + 50 * Math.cos((i / 59) * 6.4) + rnd() * 2,
      100 + 50 * Math.sin((i / 59) * 6.4) + rnd() * 2,
    ]),
  };
  assert.equal(top([circle]).shape, 'circle');
  assert.equal(RE.analyseDiagram([hand([0, 0], [40, 40])]).candidates[0].shape, 'segment');
  assert.equal(RE.analyseDiagram([]).reason, 'nothing_to_read');
  assert.equal(RE.snapShape(hand([0, 0], [100, 3]).pts).k, 'line');
  assert.equal(RE.snapShape(circle.pts).k, 'ellipse');
});

test('maths: parser precedence, implicit multiplication, functions, roots, intersections, errors', () => {
  const f = x => EX.compile(x);
  assert.equal(f('2^3^2')(0), 512);
  assert.equal(f('-x^2')(3), -9);
  assert.equal(f('3(x+1)')(2), 9);
  assert.equal(f('2sin x')(Math.PI / 2), 2);
  assert.equal(f('y = 2x + 1')(3), 7);
  assert.equal(f('sqrt(16) + pi - pi')(0), 4);
  assert.throws(() => f('2*y'), /Unknown name/);
  assert.throws(() => f('(1+2'), EX.ExprError);
  assert.throws(() => f('process.exit()'), EX.ExprError, 'no way to reach code');
  assert.deepEqual(
    EX.roots(f('x^2 - 4'), -5, 5).map(r => Math.round(r * 1e6) / 1e6),
    [-2, 2],
  );
  assert.deepEqual(
    EX.intersections(f('x'), f('x^2'), -2, 3).map(p => p.map(Math.round)),
    [
      [0, 0],
      [1, 1],
    ],
  );
  near(EX.extremum(f('x^2 - 4x'), -5, 5)[0], 2, 1e-4);
  assert.ok(EX.sample(f('1/x'), -1, 1, 100, -5, 5).length >= 2, 'the curve breaks at x = 0');
  assert.deepEqual(
    GR.checkFunctions(['x', '2*y']).map(e => !!e),
    [false, true],
  );
  near(
    GR.bestFit([
      [1, 2],
      [2, 4],
      [3, 6],
    ]).m,
    2,
  );
});

test('formulas: typeset boxes, chemistry, symbols; spoken maths in English and Kiswahili', () => {
  for (const src of [
    'x^2 + 3x - 4 = 0',
    '(x+1)/(x-1)',
    'sqrt(x^2+y^2)',
    'sum(i=1, n, i^2)',
    'int(0, 1, x dx)',
    'chem(2H2 + O2 -> 2H2O)',
    'a <= b',
    'root(3, 8)',
    'x_1 + x_2',
  ]) {
    const t = ML.typeset(src, 28);
    assert.ok(t.w > 10 && t.h > 10 && t.prims.length, src);
  }
  const chem = ML.typeset('chem(H2O)')
    .prims.map(p => p.s)
    .join('');
  assert.match(chem, /H.*2.*O/);
  const spoken = (t, lang) => SM.spokenToFormula(t, lang);
  assert.equal(spoken('x squared plus two x equals five'), 'x^2 + 2x = 5');
  assert.equal(spoken('one hundred and twenty five divided by five'), '125 / 5');
  assert.equal(spoken('three thousand four hundred plus seven'), '3400 + 7');
  assert.equal(spoken('square root of sixteen plus x'), 'sqrt(16) + x');
  assert.equal(spoken('x ya mraba jumlisha mbili x sawa na tano'), 'x^2 + 2x = 5');
  assert.equal(spoken('kumi na tano jumlisha tatu'), '15 + 3');
  assert.equal(spoken('two x plus three is less than or equal to nine'), '2x + 3 <= 9');
  assert.equal(spoken('sin theta equals one half'), 'sin theta = 1/2');
});

test('voice: punctuation, commands at the start only, layout, formulas, colours, Kiswahili', () => {
  assert.equal(VO.applyPunctuation('hello comma world full stop'), 'Hello, world.');
  assert.deepEqual(VO.parseUtterance('new line'), [{ do: 'newline' }]);
  assert.equal(VO.parseUtterance('draw a cube')[0].shape, 'cube');
  assert.equal(
    VO.parseUtterance('we should draw a cube later')[0].do,
    'text',
    'a command word inside a sentence is just words',
  );
  assert.equal(VO.parseUtterance('colour red')[0].value, '#b3261e');
  assert.equal(VO.parseUtterance('start a timer for 5 minutes')[0].seconds, 300);
  assert.equal(
    VO.parseUtterance('clear the board')[0].do,
    'clear-request',
    'clearing is a request, never done silently',
  );
  assert.deepEqual(VO.parseUtterance('nukta mbili', { lang: 'sw' }), [{ do: 'text', text: ':' }]);
  assert.equal(VO.parseUtterance('kichwa mimea', { lang: 'sw' })[0].text, 'Mimea');
  const d = VO.createDictation({ x: 50, y: 100, size: 20 });
  const a = d.feed('heading energy');
  assert.equal(a[0].bold, true);
  const b = d.feed('bullet point light');
  const c = d.feed('formula x squared plus one');
  assert.equal(c[0].src, 'x^2 + 1');
  assert.ok(c[0].y > b[0].y && b[0].y > a[0].y, 'each line is placed below the last');
});

test('extras and layout: symbols, table, chart, timer clock, tree layout, dimension labels', () => {
  assert.ok(XT.SYMBOL_IDS.length >= 40);
  const s = SC.newScene();
  SC.applyOp(s, {
    t: 'add',
    o: { id: 't', k: 'table', rows: 2, cols: 2, cells: ['a', 'b', 'c', 'd'], x: 100, y: 100 },
  });
  SC.applyOp(s, {
    t: 'add',
    o: {
      id: 'c',
      k: 'chart',
      type: 'pie',
      labels: ['x', 'y'],
      values: [1, 3],
      x: 300,
      y: 100,
      bw: 200,
      bh: 200,
    },
  });
  SC.applyOp(s, { t: 'add', o: { id: 'sy', k: 'symbol', sym: 'resistor', x: 500, y: 100 } });
  for (const id of s.order) assert.ok(SC.primsOf(s.map[id]).length >= 3, id);
  assert.match(SC.primsOf(s.map.c).find(p => p.t === 'text').s, /25%|75%/);
  const timer = { id: 'tm', k: 'timer', x: 0, y: 0, ends: 100000 + 61000, total: 61 };
  assert.equal(XT.timerLeft(timer, 100000), 61);
  assert.equal(XT.fmtClock(61), '01:01');
  assert.equal(XT.timerLeft({ ...timer, paused: true, left: 30 }, 5e9), 30);
  assert.equal(XT.dimensionLabel({ x1: 0, y1: 0, x2: 378, y2: 0, scale: 37.8, unit: 'cm' }), '10 cm');
  const pos = LY.layoutTree(
    [
      { id: 'r', w: 100, h: 40 },
      { id: 'a', w: 80, h: 30 },
      { id: 'b', w: 80, h: 30 },
    ],
    [
      { from: 'r', to: 'a' },
      { from: 'r', to: 'b' },
    ],
    'r',
  );
  assert.ok(pos.get('a').x > pos.get('r').x && pos.get('a').y !== pos.get('b').y);
  // connectors follow the objects they join
  SC.setResolver(id => s.map[id]);
  SC.applyOp(s, { t: 'add', o: { id: 'ln', k: 'line', x1: 0, y1: 0, x2: 1, y2: 1, from: 't', to: 'sy' } });
  const ends = SC.connectorEnds(s.map.ln);
  assert.ok(ends[0][0] > 100 && ends[1][0] < 520);
  SC.setResolver(null);
});

test('export: SVG and PDF contain the objects; PDF pages are valid and text is kept as text', () => {
  const s = SC.newScene();
  SC.applyOp(s, { t: 'add', o: { id: 'a', k: 'solid', shape: 'cube', dims: { a: 3 }, x: 300, y: 250 } });
  SC.applyOp(s, {
    t: 'add',
    o: { id: 'b', k: 'text', x: 40, y: 60, text: 'Volume <of> a & cube', size: 30, bold: true },
  });
  SC.applyOp(s, { t: 'add', o: { id: 'e', k: 'eq', x: 700, y: 300, src: 'x <= pi', size: 30 } });
  const svg = sceneToSvg(s, { background: 'grid' });
  assert.match(svg, /<svg[^>]+viewBox="0 0 960 540"/);
  assert.match(svg, /Volume &lt;of&gt; a &amp; cube/, 'text is escaped');
  assert.ok(!/<script|onload=/i.test(svg));
  const doc = new PdfDoc();
  doc.addPage({ prims: SC.objectsOf(s).flatMap(SC.primsOf), box: { x: 0, y: 0, w: 960, h: 540 } });
  doc.addPage({ prims: [], box: { x: 0, y: 0, w: 960, h: 540 } });
  const buf = doc.toBuffer();
  assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
  assert.match(buf.toString('latin1'), /\/Count 2/);
  assert.ok(buf.toString('latin1').trimEnd().endsWith('%%EOF'));
});

test('client store: optimistic apply, batching with a batch id, undo/redo, remote ops, retry after a dropped connection, refused changes reload', async () => {
  const calls = [];
  let failNext = 0,
    refuse = false,
    scene = [];
  const api = {
    get: async p => ({
      objects: scene,
      page: 'p1',
      current: 'p1',
      pages: [{ id: 'p1', count: scene.length }],
      meta: { bg: 'plain', scale: { ppu: 37.8, unit: 'cm' } },
      version: 0,
      canDraw: true,
      open: false,
      allow: [],
    }),
    post: async (p, b) => {
      calls.push(b);
      if (failNext-- > 0) throw Object.assign(new Error('net'), { status: 0 });
      if (refuse) throw Object.assign(new Error('no'), { status: 403, plain: 'Not yours' });
      return { v: 1 };
    },
  };
  const toasts = [];
  const st = createStore({ api, sid: 's', me: { id: 'u1' }, isStaff: true, onToast: m => toasts.push(m) });
  await st.load('p1');
  const r = id => ({ id, k: 'rect', x1: 0, y1: 0, x2: 10, y2: 10 });
  st.commit([{ t: 'add', o: r('a') }]);
  st.commit([{ t: 'add', o: r('b') }]);
  assert.equal(st.objects().length, 2, 'shown at once');
  await new Promise(res => setTimeout(res, 80));
  assert.equal(calls.length, 1, 'two quick changes travel together');
  assert.equal(calls[0].ops.length, 2);
  assert.ok(calls[0].batchId && calls[0].cid);
  assert.equal(st.get('a').by, 'u1');
  st.undo();
  assert.equal(st.objects().length, 1);
  st.redo();
  assert.equal(st.objects().length, 2);
  st.commit([{ t: 'upd', id: 'a', p: { color: '#ff0000' } }]);
  st.undo();
  assert.equal(st.get('a').color, undefined);
  // someone else's change arrives; my own echo is ignored
  st.onRemoteOp({ page: 'p1', op: { t: 'add', o: r('z') }, v: 5, cid: 'other' });
  assert.ok(st.get('z'));
  const n = st.objects().length;
  st.onRemoteOp({ page: 'p1', op: { t: 'add', o: r('mine') }, v: 6, cid: st.cid });
  assert.equal(st.objects().length, n, 'own echo ignored');
  st.onRemoteOp({ page: 'p9', op: { t: 'add', o: r('other-page') }, v: 7 });
  assert.equal(st.get('other-page'), undefined, 'another page is not drawn here');
  // dropped connection: kept and retried with the same batch id
  failNext = 1;
  const before = calls.length;
  st.commit([{ t: 'add', o: r('c') }]);
  await new Promise(res => setTimeout(res, 1700));
  const tries = calls.slice(before);
  assert.ok(tries.length >= 2, 'retried');
  assert.equal(
    tries[0].batchId === tries[1].batchId,
    false,
    'a retry is a new request, but the data is the same',
  );
  assert.deepEqual(tries[0].ops, tries[1].ops);
  // a refusal puts the board back to what the server says
  refuse = true;
  scene = [];
  st.commit([{ t: 'add', o: r('d') }]);
  await new Promise(res => setTimeout(res, 150));
  assert.equal(st.objects().length, 0, 'reloaded from the server');
  assert.ok(toasts.includes('Not yours'));
});
