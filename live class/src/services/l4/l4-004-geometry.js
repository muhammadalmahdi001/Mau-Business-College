// L4-004: accurate diagrams. The teacher gives dimensions; the server checks them (a triangle must close, a frustum's top must be
// smaller ...), works out the volumes, areas and the written working, and places the drawing on the board in one step that can also
// replace the rough sketch it came from. The server draws from its own copy of the geometry, so what is stored is always exact.
import { l4Service, wbState, pageOf, pushOps, newId, sceneOf } from '../../lib/l4.js';
import {
  SOLIDS,
  SOLID_IDS,
  checkDims,
  drawSolid,
  solidMeasures,
  VIEWS,
  threeViews,
} from '../../../frontend/js/room/board/lib/solids.js';
import {
  PLANES,
  PLANE_IDS,
  checkPlane,
  drawPlane,
  planeMeasures,
  TRI_MODES,
} from '../../../frontend/js/room/board/lib/plane.js';
import { boundsOf } from '../../../frontend/js/room/board/lib/scene.js';

export const catalogue = () => ({
  solids: SOLID_IDS.map(id => ({ id, name: SOLIDS[id].name, sw: SOLIDS[id].sw, params: SOLIDS[id].params })),
  planes: PLANE_IDS.map(id => ({
    id,
    name: PLANES[id].name,
    sw: PLANES[id].sw,
    params: PLANES[id].params || null,
    modes:
      id === 'triangle'
        ? Object.entries(TRI_MODES).map(([k, v]) => ({ id: k, name: v.name, params: v.params }))
        : undefined,
  })),
  views: Object.entries(VIEWS)
    .map(([id, v]) => ({ id, name: v.name }))
    .concat([{ id: 'three', name: 'Three views (elevation, plan, end view)' }]),
});
// Everything the pop-up needs for one shape and one set of dimensions.
export function evaluate({ kind, shape, dims, view = 'oblique', unit = 'cm', target = 240 }) {
  if (kind === 'solid') {
    const c = checkDims(shape, dims);
    if (!c.ok) return { ok: false, error: c.error };
    const rows = solidMeasures(shape, c.dims, unit);
    const pic = view === 'three' ? null : drawSolid(shape, c.dims, { view, unit, target });
    return {
      ok: true,
      dims: c.dims,
      measures: rows,
      working: rows.map(r => `${r.label}: ${r.working} = ${Math.round(r.value * 100) / 100} ${r.unit}`),
      ppu: pic?.ppu ?? 18,
      box: pic?.box ?? null,
    };
  }
  const c = checkPlane(shape, dims);
  if (!c.ok) return { ok: false, error: c.error };
  const rows = planeMeasures(shape, c.dims, unit);
  const pic = drawPlane(shape, c.dims, { unit, target });
  return {
    ok: true,
    dims: c.dims,
    measures: rows,
    working: rows.map(r => `${r.label}: ${r.working} = ${Math.round(r.value * 100) / 100} ${r.unit}`),
    ppu: pic.ppu,
    box: pic.box,
    note: c.note || c.solved?.note,
    solutions: c.solved?.solutions,
  };
}

export default l4Service({
  id: 'l4-geometry',
  code: 'L4-004',
  order: 7204,
  text: 'Accurate diagrams from dimensions: solids in oblique, isometric and three-view projection, plane figures, triangle solver (SSS, SAS, ASA, AAS, RHS, SSA), volume and area working, replacing a rough sketch in one step',
  routes(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/l4/geometry/catalogue', { need: 'teaching' }, () => catalogue());
    ctx.route('POST', '/api/v1/sessions/:sid/l4/geometry/preview', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, {
        kind: 'enum:solid|plane',
        shape: 'str:1..24',
        dims: 'obj',
        view: 'str:1..12?',
        unit: 'enum:cm|mm|m|in|ft|km?',
      });
      if (b.view && !VIEWS[b.view] && b.view !== 'three') throw new ctx.HttpError(400, 'view_invalid');
      return evaluate(b);
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l4/geometry/commit', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        page: 'str:1..20',
        kind: 'enum:solid|plane',
        shape: 'str:1..24',
        dims: 'obj',
        view: 'str:1..12?',
        unit: 'enum:cm|mm|m|in|ft|km?',
        x: 'num?',
        y: 'num?',
        fitW: 'num:20..4000?',
        fitH: 'num:20..4000?',
        replace: 'arr:..300?',
        labels: 'bool?',
        hidden: 'bool?',
        marks: 'bool?',
        color: 'str:4..9?',
        working: 'bool?',
      });
      if (b.view && !VIEWS[b.view] && b.view !== 'three') throw new ctx.HttpError(400, 'view_invalid');
      const ev = evaluate({ ...b, target: Math.max(b.fitW || 240, b.fitH || 240) });
      if (!ev.ok) throw new ctx.HttpError(422, 'dimensions_invalid', { message: ev.error });
      const s = wbState(ctx, r.session.id);
      const page = s.pages.find(p => p.id === b.page);
      if (!page) throw new ctx.HttpError(404, 'page_not_found');
      // fit the new drawing into the space of the sketch it replaces
      let ppu = ev.ppu;
      if (b.fitW && b.fitH && ev.box && ev.box.w && ev.box.h)
        ppu = ev.ppu * Math.min(b.fitW / ev.box.w, b.fitH / ev.box.h);
      const id = newId('g');
      const base = {
        id,
        k: b.kind,
        shape: b.shape,
        dims: ev.dims,
        unit: b.unit || 'cm',
        x: b.x ?? 480,
        y: b.y ?? 270,
        scale: Math.round(ppu * 1000) / 1000,
        labels: b.labels !== false,
      };
      const obj =
        b.kind === 'solid'
          ? { ...base, view: b.view || 'oblique', hidden: b.hidden !== false }
          : { ...base, marks: b.marks !== false };
      if (b.color) obj.color = b.color;
      const ops = [];
      const scene = sceneOf(page);
      const rep = (b.replace || []).filter(x => typeof x === 'string' && scene.map[x]);
      if (rep.length) ops.push({ t: 'del', ids: rep });
      ops.push({ t: 'add', o: obj });
      const ids = [id];
      if (b.working) {
        const wid = newId('w');
        const bd = boundsOf({ ...obj, k: b.kind });
        ops.push({
          t: 'add',
          o: {
            id: wid,
            k: 'text',
            x: (b.x ?? 480) - bd.w / 2,
            y: (b.y ?? 270) + bd.h / 2 + 40,
            text: ev.working.join('\n'),
            size: 17,
            color: '#14201c',
            font: 'mono',
          },
        });
        ids.push(wid);
      }
      pushOps(ctx, r, s, page, ops);
      ctx.log.audit(r, 'board.diagram_made', { kind: b.kind, shape: b.shape, replaced: rep.length });
      return { ids, measures: ev.measures, working: ev.working };
    });
    void pageOf;
    void threeViews;
  },
});
