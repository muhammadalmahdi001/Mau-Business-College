// Recognising what a teacher drew. Three jobs:
//  1. snapShape(points): a single rough stroke becomes a clean line, rectangle, triangle, circle or ellipse ("hold to snap").
//  2. analyseDiagram(objects): rough strokes of a figure become a tidy graph of corners and edges, which is matched against
//     the solids and plane figures (a hand-drawn cube becomes "cuboid or cube", a drawn triangle becomes "triangle").
//  3. the result names which drawn edge is which measurement (length, width, height ...) so the dimension tool can
//     highlight an edge when its field is selected, and pre-fills sensible numbers from the proportions of the drawing.
import * as V from './vec.js';
import { SOLIDS } from './solids.js';

const DEG = V.toDeg;
const diagOf = pts => {
  const b = V.bbox(pts);
  return Math.hypot(b.w, b.h);
};

// ------------------------------------------------------------------ strokes
// Strong corners of a stroke: RDP keeps the points that matter, then near-straight joints are dropped.
export function corners(pts, eps) {
  let c = V.rdp(pts, eps);
  let changed = true;
  while (changed && c.length > 2) {
    changed = false;
    for (let i = 1; i < c.length - 1; i++) {
      const a = V.sub(c[i], c[i - 1]),
        b = V.sub(c[i + 1], c[i]);
      const turn = DEG(V.angleBetween(a, b));
      if (turn < 24 || V.len(a) < eps * 1.2 || V.len(b) < eps * 1.2) {
        c.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return c;
}
const turnsOf = c => {
  const out = [];
  for (let i = 1; i < c.length - 1; i++)
    out.push(DEG(V.angleBetween(V.sub(c[i], c[i - 1]), V.sub(c[i + 1], c[i]))));
  return out;
};

// type: 'dot' | 'line' | 'polyline' | 'closed' | 'ellipse' | 'arc' | 'scribble'
export function classifyStroke(pts0) {
  const pts = pts0.map(p => [p[0], p[1]]);
  const L = V.pathLength(pts),
    diag = diagOf(pts);
  if (pts.length < 2 || L < 6) return { type: 'dot', verts: pts.slice(0, 1) };
  const eps = V.clamp(diag * 0.05, 3, 20);
  const gap = V.dist(pts[0], pts[pts.length - 1]);
  const closed = gap < Math.max(L * 0.16, 8) && L > 40;
  if (!closed) {
    const fl = V.fitLine(pts);
    if (fl.rms < Math.max(2.5, L * 0.03))
      return { type: 'line', verts: [pts[0], pts[pts.length - 1]], rms: fl.rms };
    const c = corners(pts, eps);
    if (c.length <= 7 && turnsOf(c).every(t => t > 30)) return { type: 'polyline', verts: c };
    // a smooth open curve: an arc of an ellipse or circle
    const circ = V.fitCircle(pts);
    if (circ && circ.rms < circ.r * 0.09 && circ.r < 5000 && c.length > 4)
      return { type: 'arc', circle: circ, verts: [pts[0], pts[pts.length - 1]], pts };
    return { type: 'scribble', verts: c };
  }
  const ring = pts.slice();
  ring[ring.length - 1] = ring[0];
  const c = corners(ring, eps);
  const verts = c.slice(0, -1);
  const turnsClosed = [];
  for (let i = 0; i < verts.length; i++)
    turnsClosed.push(
      DEG(
        V.angleBetween(
          V.sub(verts[i], verts[(i + verts.length - 1) % verts.length]),
          V.sub(verts[(i + 1) % verts.length], verts[i]),
        ),
      ),
    );
  const sharp = turnsClosed.filter(t => t > 40).length;
  const el = V.fitEllipse(ring);
  // A round stroke still has many bends when looked at finely; a hand-drawn polygon only has its few corners.
  const fine = corners(ring, Math.max(2, diag * 0.018)).length - 1;
  if (el && el.rms < 0.12 && (sharp < 3 || fine >= 8)) return { type: 'ellipse', ellipse: el, verts };
  if (verts.length >= 3 && verts.length <= 12 && sharp >= 3) return { type: 'closed', verts };
  if (el && el.rms < 0.16) return { type: 'ellipse', ellipse: el, verts };
  return { type: 'scribble', verts };
}

// ------------------------------------------------------------------ snapping one stroke to a clean shape
// Returns a board object spec (without id) or null. `axis` snaps near-horizontal/vertical lines and near-aligned boxes.
export function snapShape(pts, { axis = true } = {}) {
  if (pts.length < 3) return null;
  const cl = classifyStroke(pts);
  const tol = DEG(0.07);
  if (cl.type === 'line') {
    let [a, b] = cl.verts;
    if (axis) {
      const ang = DEG(Math.atan2(b[1] - a[1], b[0] - a[0]));
      const mod = ((ang % 90) + 90) % 90;
      if (mod < tol * 1.2 || mod > 90 - tol * 1.2) {
        if (Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1])) b = [b[0], a[1]];
        else b = [a[0], b[1]];
      }
    }
    return { k: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1], head: 'none' };
  }
  if (cl.type === 'ellipse') {
    const e = cl.ellipse;
    const round = Math.abs(e.rx - e.ry) / Math.max(e.rx, e.ry) < 0.14;
    if (round) {
      const r = (e.rx + e.ry) / 2;
      return { k: 'ellipse', cx: e.c[0], cy: e.c[1], rx: r, ry: r };
    }
    const aligned = Math.abs(Math.sin(e.rot)) < 0.12 || Math.abs(Math.cos(e.rot)) < 0.12;
    const swap = Math.abs(Math.cos(e.rot)) < 0.5;
    return {
      k: 'ellipse',
      cx: e.c[0],
      cy: e.c[1],
      rx: aligned ? (swap ? e.ry : e.rx) : e.rx,
      ry: aligned ? (swap ? e.rx : e.ry) : e.ry,
      ...(aligned ? {} : { rot: e.rot }),
    };
  }
  if (cl.type === 'closed') {
    const v = cl.verts;
    if (v.length === 4) {
      const ang = v.map((p, i) => DEG(V.angleBetween(V.sub(v[(i + 3) % 4], p), V.sub(v[(i + 1) % 4], p))));
      if (ang.every(a => Math.abs(a - 90) < 16)) {
        const b = V.bbox(v);
        const axisAligned = v.every(
          p =>
            Math.min(Math.abs(p[0] - b.x), Math.abs(p[0] - b.x2)) < b.w * 0.2 &&
            Math.min(Math.abs(p[1] - b.y), Math.abs(p[1] - b.y2)) < b.h * 0.2,
        );
        if (axisAligned && axis) return { k: 'rect', x1: b.x, y1: b.y, x2: b.x2, y2: b.y2 };
      }
    }
    return { k: 'poly', pts: v.map(p => [p[0], p[1]]), closed: true };
  }
  if (cl.type === 'polyline') return { k: 'poly', pts: cl.verts.map(p => [p[0], p[1]]), closed: false };
  return null;
}

// ------------------------------------------------------------------ objects -> segments and curves
function toGeometry(objs) {
  const segs = [],
    curves = [];
  const addPoly = (vs, closed) => {
    for (let i = 0; i < vs.length - (closed ? 0 : 1); i++) segs.push([vs[i], vs[(i + 1) % vs.length]]);
  };
  for (const o of objs) {
    if (o.k === 'stroke') {
      const c = classifyStroke(o.pts);
      if (c.type === 'line') segs.push([c.verts[0], c.verts[1]]);
      else if (c.type === 'polyline') addPoly(c.verts, false);
      else if (c.type === 'closed') addPoly(c.verts, true);
      else if (c.type === 'ellipse')
        curves.push({
          type: 'ellipse',
          c: c.ellipse.c,
          rx: c.ellipse.rx,
          ry: c.ellipse.ry,
          rot: c.ellipse.rot,
        });
      else if (c.type === 'arc') {
        const b = V.bbox(o.pts);
        curves.push({ type: 'arc', c: V.boxCentre(b), rx: b.w / 2, ry: b.h / 2, rot: 0, pts: o.pts });
      } else if (c.type === 'scribble' && c.verts.length >= 2) addPoly(c.verts, false);
    } else if (o.k === 'line')
      segs.push([
        [o.x1, o.y1],
        [o.x2, o.y2],
      ]);
    else if (o.k === 'rect')
      addPoly(
        [
          [o.x1, o.y1],
          [o.x2, o.y1],
          [o.x2, o.y2],
          [o.x1, o.y2],
        ],
        true,
      );
    else if (o.k === 'poly')
      addPoly(
        o.pts.map(p => [p[0], p[1]]),
        !!o.closed,
      );
    else if (o.k === 'ellipse')
      curves.push({ type: 'ellipse', c: [o.cx, o.cy], rx: o.rx, ry: o.ry, rot: o.rot || 0 });
  }
  return { segs, curves };
}

// ------------------------------------------------------------------ the corner/edge graph
export function buildGraph(segs0, tol) {
  let segs = segs0.filter(s => V.dist(s[0], s[1]) > tol * 0.5).map(s => [s[0].slice(), s[1].slice()]);
  // 1. overshoot: where two segments cross and one end sticks out a little past the crossing, pull that end back to the crossing
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++) {
      const hit = V.segIntersect(segs[i][0], segs[i][1], segs[j][0], segs[j][1]);
      if (!hit) continue;
      for (const [s, idx] of [
        [segs[i], 0],
        [segs[i], 1],
        [segs[j], 0],
        [segs[j], 1],
      ]) {
        if (V.dist(s[idx], hit.p) < tol * 1.4) s[idx] = hit.p.slice();
      }
    }
  // 2. T-junctions: an end that lands on the inside of another segment splits that segment there
  let again = true,
    guard = 0;
  while (again && guard++ < 40) {
    again = false;
    outer: for (let i = 0; i < segs.length; i++)
      for (const end of [0, 1]) {
        const p = segs[i][end];
        for (let j = 0; j < segs.length; j++) {
          if (i === j) continue;
          const [a, b] = segs[j];
          if (V.dist(p, a) < tol || V.dist(p, b) < tol) continue;
          const sd = V.segDist(p, a, b);
          if (sd.d < tol && sd.t > 0.04 && sd.t < 0.96) {
            segs[i][end] = sd.q.slice();
            segs.splice(j, 1, [a, sd.q.slice()], [sd.q.slice(), b]);
            again = true;
            break outer;
          }
        }
      }
  }
  // 3. cluster end points
  const verts = [];
  const find = p => {
    for (const v of verts) if (V.dist(v.p, p) < tol * 1.1) return v;
    const v = { p: p.slice(), id: verts.length, n: 0 };
    verts.push(v);
    return v;
  };
  const edges = new Map();
  for (const [a, b] of segs) {
    const va = find(a),
      vb = find(b);
    if (va === vb) continue;
    const k = Math.min(va.id, vb.id) + '-' + Math.max(va.id, vb.id);
    if (!edges.has(k)) edges.set(k, { a: Math.min(va.id, vb.id), b: Math.max(va.id, vb.id) });
  }
  // centre each vertex on the mean of its members would need membership; the first point is accurate enough after snapping
  let es = [...edges.values()];
  // 4. a vertex with two collinear edges is not a corner: merge the two edges into one
  let merged = true;
  while (merged) {
    merged = false;
    const deg = new Map();
    for (const e of es) {
      deg.set(e.a, (deg.get(e.a) || 0) + 1);
      deg.set(e.b, (deg.get(e.b) || 0) + 1);
    }
    for (const [vid, d] of deg) {
      if (d !== 2) continue;
      const inc = es.filter(e => e.a === vid || e.b === vid);
      const o1 = inc[0].a === vid ? inc[0].b : inc[0].a,
        o2 = inc[1].a === vid ? inc[1].b : inc[1].a;
      const ang = DEG(V.angleBetween(V.sub(verts[o1].p, verts[vid].p), V.sub(verts[o2].p, verts[vid].p)));
      if (ang > 168 && o1 !== o2) {
        es = es.filter(e => !inc.includes(e));
        const k1 = Math.min(o1, o2),
          k2 = Math.max(o1, o2);
        if (!es.some(e => e.a === k1 && e.b === k2)) es.push({ a: k1, b: k2 });
        merged = true;
        break;
      }
    }
  }
  const used = new Set(es.flatMap(e => [e.a, e.b]));
  const map = new Map();
  const vs = [];
  for (const v of verts)
    if (used.has(v.id)) {
      map.set(v.id, vs.length);
      vs.push({ p: v.p, id: vs.length });
    }
  const E = es.map(e => ({ a: map.get(e.a), b: map.get(e.b), len: V.dist(verts[e.a].p, verts[e.b].p) }));
  const adj = vs.map(() => new Set());
  for (const e of E) {
    adj[e.a].add(e.b);
    adj[e.b].add(e.a);
  }
  return { verts: vs, edges: E, adj };
}
export const degreeOf = (g, i) => g.adj[i].size;

// ------------------------------------------------------------------ graph isomorphism (small graphs, backtracking)
export function isomorphism(G, H) {
  const n = G.adj.length;
  if (n !== H.adj.length) return null;
  const dg = G.adj.map(s => s.size),
    dh = H.adj.map(s => s.size);
  if ([...dg].sort().join() !== [...dh].sort().join()) return null;
  const order = [...Array(n).keys()].sort((a, b) => dg[b] - dg[a]);
  const map = Array(n).fill(-1),
    used = Array(n).fill(false);
  const go = k => {
    if (k === n) return true;
    const u = order[k];
    for (let v = 0; v < n; v++) {
      if (used[v] || dh[v] !== dg[u]) continue;
      let ok = true;
      for (const w of G.adj[u]) if (map[w] >= 0 && !H.adj[v].has(map[w])) ok = false;
      if (ok)
        for (let w = 0; w < n; w++) if (map[w] >= 0 && H.adj[v].has(map[w]) && !G.adj[u].has(w)) ok = false;
      if (!ok) continue;
      map[u] = v;
      used[v] = true;
      if (go(k + 1)) return true;
      map[u] = -1;
      used[v] = false;
    }
    return false;
  };
  return go(0) ? map : null;
}
const graphFromEdges = (n, list) => {
  const adj = Array.from({ length: n }, () => new Set());
  for (const [a, b] of list) {
    adj[a].add(b);
    adj[b].add(a);
  }
  return { adj, edges: list.map(([a, b]) => ({ a, b })) };
};
const edgesOfModel = m => {
  const s = new Set();
  for (const f of m.faces)
    for (let i = 0; i < f.length; i++) {
      const a = f[i],
        b = f[(i + 1) % f.length];
      s.add(Math.min(a, b) + '-' + Math.max(a, b));
    }
  return [...s].map(k => k.split('-').map(Number));
};

// ------------------------------------------------------------------ templates
// Each template: the graph of the solid, the shapes it may be, and which template edges are which role.
function makeTemplates() {
  const out = [];
  const add = (id, shapes, model, roles, note) => {
    const edges = edgesOfModel(model);
    out.push({
      id,
      shapes,
      n: model.verts.length,
      edges,
      graph: graphFromEdges(model.verts.length, edges),
      roles: roles(edges, model),
      note,
    });
  };
  const cuboid = SOLIDS.cuboid.build({ l: 2, w: 2, h: 2 });
  add('q3', ['cuboid', 'cube', 'frustum'], cuboid, edges =>
    edges.map(([a, b]) => {
      const lo = Math.min(a, b),
        hi = Math.max(a, b);
      if (hi - lo === 4) return 'z';
      return (lo % 4 === 0 && hi % 4 === 1) || (lo % 4 === 2 && hi % 4 === 3) ? 'x' : 'y';
    }),
  );
  add('tri-prism', ['triprism'], SOLIDS.triprism.build({ a: 3, b: 4, c: 5, h: 2 }), edges =>
    edges.map(([a, b]) => (Math.abs(a - b) === 3 ? 'h' : 'base')),
  );
  for (let n = 4; n <= 8; n++) {
    if (n !== 4)
      add('prism' + n, ['prism'], SOLIDS.prism.build({ n, a: 2, h: 3 }), edges =>
        edges.map(([a, b]) => (Math.abs(a - b) === n ? 'h' : 'base')),
      );
    add(
      'pyr' + n,
      n === 4 ? ['pyramid', 'spyramid'] : ['spyramid'],
      SOLIDS.spyramid.build({ n, a: 2, h: 3 }),
      edges => edges.map(([a, b]) => (Math.max(a, b) === n ? 'apex' : 'base')),
    );
  }
  add('tetra', ['tetra', 'spyramid'], SOLIDS.tetra.build({ a: 2, b: 2, c: 2, h: 2 }), edges =>
    edges.map(([a, b]) => (Math.max(a, b) === 3 ? 'apex' : 'base')),
  );
  return out;
}
let TEMPLATES = null;
const templates = () => (TEMPLATES ||= makeTemplates());
function combos(n, k) {
  const out = [];
  const go = (start, cur) => {
    if (cur.length === k) return out.push(cur.slice());
    for (let i = start; i < n; i++) {
      cur.push(i);
      go(i + 1, cur);
      cur.pop();
    }
  };
  go(0, []);
  return out;
}

// Finds the best template for a drawn graph. A drawing may leave out hidden edges (up to 3) or a whole hidden corner.
function matchSolid(G) {
  const found = [];
  const nG = G.adj.length,
    mG = G.edges.length;
  for (const T of templates()) {
    // full match, and then variants with edges left out (hidden edges not drawn)
    for (let k = 0; k <= 3; k++) {
      if (T.n !== nG || T.edges.length - k !== mG) continue;
      for (const drop of k === 0 ? [[]] : combos(T.edges.length, k)) {
        const keep = T.edges.map((e, i) => [e, i]).filter(([, i]) => !drop.includes(i));
        const Hg = graphFromEdges(
          T.n,
          keep.map(([e]) => e),
        );
        if (Hg.adj.some(s => s.size === 0)) continue;
        const map = isomorphism(G, Hg);
        if (map) {
          found.push({ T, k, map, keep: keep.map(([, i]) => i), score: 1 - 0.15 * k });
          break;
        }
      }
      if (found.some(f => f.T === T && f.k === k)) break;
    }
    // one hidden corner left out: the template minus one vertex
    if (T.n >= 6 && T.n - 1 === nG) {
      for (let rv = 0; rv < T.n; rv++) {
        const idx = [...Array(T.n).keys()].filter(i => i !== rv);
        const remap = new Map(idx.map((v, i) => [v, i]));
        const keep = T.edges.map((e, i) => [e, i]).filter(([[a, b]]) => a !== rv && b !== rv);
        const Hg = graphFromEdges(
          nG,
          keep.map(([[a, b]]) => [remap.get(a), remap.get(b)]),
        );
        if (Hg.edges.length !== mG) continue;
        const map = isomorphism(G, Hg);
        if (map) {
          found.push({
            T,
            k: 3,
            map: map.map(v => idx[v]),
            keep: keep.map(([, i]) => i),
            score: 0.78,
            hiddenCorner: true,
          });
          break;
        }
      }
    }
  }
  found.sort((a, b) => b.score - a.score);
  const seenT = new Set();
  return found.filter(f => (seenT.has(f.T.id) ? false : seenT.add(f.T.id))).slice(0, 3);
}

// ------------------------------------------------------------------ geometry helpers on the drawn graph
const edgeDir = (G, e) => V.sub(G.verts[e.b].p, G.verts[e.a].p);
function meanLen(G, es) {
  return es.length ? es.reduce((s, e) => s + e.len, 0) / es.length : 0;
}
// A cycle through the whole graph when it is one simple ring (every corner has exactly two neighbours).
function ringOrder(G) {
  const n = G.adj.length;
  if (n < 3 || G.edges.length !== n || G.adj.some(s => s.size !== 2)) return null;
  const order = [0];
  let prev = -1,
    cur = 0;
  while (order.length < n) {
    const nxt = [...G.adj[cur]].find(x => x !== prev && !order.includes(x));
    if (nxt === undefined) return null;
    order.push(nxt);
    prev = cur;
    cur = nxt;
  }
  return order;
}
const round1 = x => Math.round(x * 10) / 10;
function niceScale(maxPx, target = 6) {
  const k = target / maxPx;
  return k;
}

// ------------------------------------------------------------------ the analysis
// objs: board objects (strokes, lines, rects, polys, ellipses). Returns candidates, best first.
export function analyseDiagram(objs) {
  const { segs, curves } = toGeometry(objs);
  const allPts = [
    ...segs.flat(),
    ...curves.flatMap(c => [
      [c.c[0] - c.rx, c.c[1] - c.ry],
      [c.c[0] + c.rx, c.c[1] + c.ry],
    ]),
  ];
  if (!allPts.length) return { candidates: [], graph: null, curves, bbox: null, reason: 'nothing_to_read' };
  const bbox = V.bbox(allPts);
  const diag = Math.hypot(bbox.w, bbox.h);
  const tol = V.clamp(diag * 0.045, 6, 22);
  const G = buildGraph(segs, tol);
  const candidates = [];
  const add = c => candidates.push({ ...c });

  // --- curved solids and round plane figures
  const full = curves.filter(c => c.type === 'ellipse'),
    arcs = curves.filter(c => c.type === 'arc');
  const roundish = c => Math.abs(c.rx - c.ry) / Math.max(c.rx, c.ry) < 0.16;
  if (!G.edges.length && full.length === 1 && !arcs.length) {
    const c = full[0];
    if (roundish(c))
      add({
        kind: 'plane',
        shape: 'circle',
        score: 0.9,
        dims: { r: round1(niceScale(c.rx * 2, 6) * c.rx) },
        note: 'A round shape',
      });
    else
      add({
        kind: 'plane',
        shape: 'ellipse',
        score: 0.85,
        dims: {
          a: round1(niceScale(Math.max(c.rx, c.ry) * 2) * c.rx),
          b: round1(niceScale(Math.max(c.rx, c.ry) * 2) * c.ry),
        },
      });
  }
  if (full.length + arcs.length >= 1 && curves.length <= 3 && G.edges.length >= 2) {
    const k = niceScale(Math.max(bbox.w, bbox.h), 7);
    const wide = curves.reduce((m, c) => (c.rx > m.rx ? c : m), curves[0]);
    const vertical = G.edges.filter(e => Math.abs(edgeDir(G, e)[0]) < Math.abs(edgeDir(G, e)[1]) * 0.4);
    if (curves.length >= 2 && vertical.length >= 2) {
      const r = wide.rx * k,
        h = Math.max(...vertical.map(e => e.len)) * k;
      add({
        kind: 'solid',
        shape: 'cylinder',
        score: 0.9,
        dims: { r: round1(r), h: round1(h) },
        note: 'Two ovals joined by two straight sides',
      });
    } else if (curves.length >= 1 && G.edges.length === 2) {
      const apexDeg = G.adj.findIndex(s => s.size === 2);
      if (apexDeg >= 0)
        add({
          kind: 'solid',
          shape: 'cone',
          score: 0.88,
          dims: { r: round1(wide.rx * k), h: round1(Math.max(...G.edges.map(e => e.len)) * k * 0.9) },
          note: 'An oval with two sides meeting at a point',
        });
    }
  }
  if (!G.edges.length && full.length >= 1 && curves.length >= 2 && full.some(roundish)) {
    const big = full.reduce((m, c) => (c.rx > m.rx ? c : m), full[0]);
    add({
      kind: 'solid',
      shape: 'sphere',
      score: 0.88,
      dims: { r: round1(niceScale(big.rx * 2, 6) * big.rx) },
      note: 'A circle with an oval across it',
    });
  }

  // --- a single segment and an angle
  if (G.edges.length === 1 && !curves.length)
    add({
      kind: 'plane',
      shape: 'segment',
      score: 0.8,
      dims: { len: round1(niceScale(G.edges[0].len, 6) * G.edges[0].len) },
    });
  if (G.edges.length === 2 && G.adj.filter(s => s.size === 2).length === 1) {
    const c = G.adj.findIndex(s => s.size === 2);
    const [p, q] = [...G.adj[c]];
    const ang = DEG(V.angleBetween(V.sub(G.verts[p].p, G.verts[c].p), V.sub(G.verts[q].p, G.verts[c].p)));
    add({
      kind: 'plane',
      shape: 'angle',
      score: 0.82,
      dims: { A: Math.abs(ang - 90) < 5 ? 90 : Math.round(ang), len: 6 },
      note: `The angle you drew measures about ${Math.round(ang)}°`,
    });
  }

  // --- rings: triangle, quadrilaterals, regular polygons
  const ring = ringOrder(G);
  if (ring) {
    const pts = ring.map(i => G.verts[i].p);
    const n = pts.length;
    const sides = pts.map((p, i) => V.dist(p, pts[(i + 1) % n]));
    const angles = pts.map((p, i) =>
      DEG(V.angleBetween(V.sub(pts[(i + n - 1) % n], p), V.sub(pts[(i + 1) % n], p))),
    );
    const rel = (a, b) => Math.abs(a - b) / Math.max(a, b);
    const maxSide = Math.max(...sides);
    const k = niceScale(maxSide, 6);
    if (n === 3) {
      const [a, b, c] = [sides[1], sides[2], sides[0]]; // a opposite vertex 0 ...
      const srt = [...sides].sort((x, y) => x - y);
      let eq =
        rel(srt[0], srt[2]) < 0.1
          ? 'equilateral'
          : rel(srt[0], srt[1]) < 0.1 || rel(srt[1], srt[2]) < 0.1
            ? 'isosceles'
            : '';
      const right = Math.abs(Math.max(...angles) - 90) < 7;
      let s0 = sides.map(x => round1(x * k));
      if (eq === 'equilateral') s0 = s0.map(() => round1(s0[0]));
      else if (eq === 'isosceles') {
        const m = (srt[0] + srt[1]) / 2 < (srt[1] + srt[2]) / 2 ? [srt[0], srt[1]] : [srt[1], srt[2]];
        const v = round1(((m[0] + m[1]) / 2) * k);
        s0 = sides.map(x => (m.some(y => rel(x, y) < 0.05) ? v : round1(x * k)));
      }
      if (right) {
        const hi = sides.indexOf(maxSide);
        const legs = s0.filter((_, i) => i !== hi);
        s0[hi] = round1(Math.hypot(legs[0], legs[1]));
      }
      void a;
      void b;
      void c;
      const lab = [eq, right ? 'right-angled' : ''].filter(Boolean).join(' ');
      add({
        kind: 'plane',
        shape: 'triangle',
        score: 0.95,
        dims: { mode: 'SSS', a: s0[1], b: s0[2], c: s0[0] },
        note: lab ? `A ${lab} triangle` : 'A triangle',
        ring: ring.slice(),
        tag: lab,
      });
    } else if (n === 4) {
      const rightAll = angles.every(a => Math.abs(a - 90) < 11);
      const oppEq = rel(sides[0], sides[2]) < 0.14 && rel(sides[1], sides[3]) < 0.14;
      const par = (i, j) => {
        const u = V.sub(pts[(i + 1) % 4], pts[i]),
          v = V.sub(pts[(j + 1) % 4], pts[j]);
        const t = DEG(V.angleBetween(u, v));
        return t < 9 || t > 171;
      };
      const allEq = Math.max(...sides) / Math.min(...sides) < 1.14;
      if (rightAll && allEq)
        add({
          kind: 'plane',
          shape: 'square',
          score: 0.95,
          dims: { a: round1(maxSide * k) },
          note: 'A square',
        });
      else if (rightAll && oppEq) {
        const l = Math.max(sides[0], sides[1]),
          w = Math.min(sides[0], sides[1]);
        add({
          kind: 'plane',
          shape: 'rectangle',
          score: 0.95,
          dims: { l: round1(l * k), w: round1(w * k) },
          note: 'A rectangle',
        });
        if (allEq) add({ kind: 'plane', shape: 'square', score: 0.9, dims: { a: round1(maxSide * k) } });
      } else if (par(0, 2) && par(1, 3)) {
        const A = Math.round(Math.min(angles[0], 180 - angles[0]));
        if (allEq)
          add({
            kind: 'plane',
            shape: 'rhombus',
            score: 0.92,
            dims: { a: round1(maxSide * k), A },
            note: 'A rhombus',
          });
        else
          add({
            kind: 'plane',
            shape: 'parallelogram',
            score: 0.92,
            dims: {
              a: round1(Math.max(sides[0], sides[1]) * k),
              b: round1(Math.min(sides[0], sides[1]) * k),
              A,
            },
            note: 'A parallelogram',
          });
      } else if (par(0, 2) || par(1, 3)) {
        const base = par(0, 2) ? 0 : 1;
        const a = sides[base],
          b = sides[base + 2];
        const top = V.sub(pts[(base + 3) % 4], pts[(base + 2) % 4]);
        const bot = V.sub(pts[(base + 1) % 4], pts[base]);
        const hgt = Math.abs(V.cross(bot, V.sub(pts[(base + 3) % 4], pts[base]))) / V.len(bot);
        void top;
        add({
          kind: 'plane',
          shape: 'trapezium',
          score: 0.9,
          dims: { a: round1(Math.max(a, b) * k), b: round1(Math.min(a, b) * k), h: round1(hgt * k), s: 0 },
          note: 'A trapezium (one pair of parallel sides)',
        });
      }
    } else if (n >= 5) {
      const reg =
        Math.max(...sides) / Math.min(...sides) < 1.18 && angles.every(a => Math.abs(a - angles[0]) < 16);
      if (reg)
        add({
          kind: 'plane',
          shape: 'polygon',
          score: 0.9,
          dims: { n, a: round1(maxSide * k * 0.7) },
          note: `A regular polygon with ${n} sides`,
        });
    }
  }

  // --- solids by their graph
  if (G.adj.length >= 4 && G.edges.length >= 5) {
    for (const m of matchSolid(G)) {
      const T = m.T;
      const roleOf = new Map(); // drawn edge index -> role name
      G.edges.forEach((e, i) => {
        // which template edge does drawn edge e map to
        const ta = m.map[e.a],
          tb = m.map[e.b];
        const idx = T.edges.findIndex(([x, y]) => (x === ta && y === tb) || (x === tb && y === ta));
        if (idx >= 0) roleOf.set(i, T.roles[idx]);
      });
      const byRole = {};
      for (const [i, r] of roleOf) (byRole[r] ||= []).push(i);
      const mean = r =>
        meanLen(
          G,
          (byRole[r] || []).map(i => G.edges[i]),
        );
      const k = niceScale(Math.max(bbox.w, bbox.h), 6.5);
      const emit = (shape, score, dims, roles, note) =>
        add({ kind: 'solid', shape, score: score * m.score, dims, roles, note });
      if (T.id === 'q3') {
        // which of x, y, z is length, width, height: height is the most vertical, length the most horizontal of the rest
        const vert = r => {
          const es = (byRole[r] || []).map(i => edgeDir(G, G.edges[i]));
          return es.length ? es.reduce((s, d) => s + Math.abs(d[1]) / (V.len(d) || 1), 0) / es.length : 0;
        };
        const names = ['x', 'y', 'z'].sort((p, q) => vert(q) - vert(p));
        const hR = names[0];
        const rest = names.slice(1).sort((p, q) => {
          const hz = r => {
            const es = (byRole[r] || []).map(i => edgeDir(G, G.edges[i]));
            return es.length ? es.reduce((s, d) => s + Math.abs(d[0]) / (V.len(d) || 1), 0) / es.length : 0;
          };
          return hz(q) - hz(p);
        });
        const [lR, wR] = rest;
        const roles = { l: byRole[lR] || [], w: byRole[wR] || [], h: byRole[hR] || [] };
        const l = mean(lR) * k,
          h = mean(hR) * k,
          w = mean(wR) * k * 1.6;
        const edgesSimilar = Math.max(l, h) / Math.max(1e-9, Math.min(l, h)) < 1.18;
        const cubeLike = edgesSimilar && w / Math.max(l, h) < 1.3;
        const cubeEdge = round1((l + h) / 2);
        const frustumLike = (() => {
          // frustum: the two "end" squares differ clearly in size
          const sizes = ['x', 'y', 'z'].map(r => {
            const es = (byRole[r] || []).map(i => G.edges[i].len).sort((p, q) => p - q);
            return es.length >= 4 ? es[0] / es[es.length - 1] : 1;
          });
          return Math.min(...sizes) < 0.72;
        })();
        if (frustumLike)
          emit(
            'frustum',
            0.85,
            { a: round1(Math.max(l, w)), b: round1(Math.max(l, w) * 0.5), h: round1(h) },
            roles,
            'A cuboid whose two ends are different sizes looks like a frustum',
          );
        emit(
          'cuboid',
          cubeLike ? 0.86 : 0.95,
          { l: round1(l), w: round1(Math.max(0.1, w)), h: round1(h) },
          roles,
          'A box shape: length, width and height',
        );
        emit(
          'cube',
          cubeLike ? 0.96 : 0.7,
          { a: cubeEdge },
          { a: [...roles.l, ...roles.w, ...roles.h] },
          'A cube: every edge the same',
        );
      } else if (T.id === 'tri-prism') {
        const bs = byRole.base || [];
        const sd = bs.map(i => G.edges[i].len).sort((p, q) => q - p);
        emit(
          'triprism',
          0.95,
          {
            a: round1((sd[0] || 5) * k),
            b: round1((sd[1] || 4) * k),
            c: round1((sd[2] || 3) * k),
            h: round1(mean('h') * k * 1.6),
          },
          { h: byRole.h || [], base: bs },
          'A prism with a triangle at its ends',
        );
      } else if (T.id.startsWith('prism')) {
        const n = Number(T.id.slice(5));
        emit(
          'prism',
          0.93,
          { n, a: round1(mean('base') * k), h: round1(mean('h') * k) },
          { a: byRole.base || [], h: byRole.h || [] },
          `A prism with a ${n}-sided base`,
        );
      } else if (T.id.startsWith('pyr')) {
        const n = Number(T.id.slice(3));
        const aE = round1(mean('base') * k);
        for (const s of T.shapes)
          if (s === 'pyramid')
            emit(
              'pyramid',
              0.93,
              { l: aE, w: aE, h: round1(mean('apex') * k * 0.9) },
              { a: byRole.base || [] },
              'A pyramid with a rectangle for a base',
            );
          else
            emit(
              'spyramid',
              0.9,
              { n, a: aE, h: round1(mean('apex') * k * 0.9) },
              { a: byRole.base || [] },
              `A pyramid with a ${n}-sided base`,
            );
      } else if (T.id === 'tetra') {
        const bs = (byRole.base || []).map(i => G.edges[i].len).sort((p, q) => q - p);
        emit(
          'tetra',
          0.92,
          {
            a: round1((bs[0] || 4) * k),
            b: round1((bs[1] || 4) * k),
            c: round1((bs[2] || 4) * k),
            h: round1(mean('apex') * k * 0.9),
          },
          { base: byRole.base || [] },
          'A triangle-based pyramid',
        );
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  // drop duplicates of the same shape, keep the best
  const seen = new Set();
  const uniq = candidates.filter(c => (seen.has(c.kind + c.shape) ? false : seen.add(c.kind + c.shape)));
  return { candidates: uniq, graph: G, curves, bbox, tol, reason: uniq.length ? null : 'not_recognised' };
}
