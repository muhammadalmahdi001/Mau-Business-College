// L4-005: reading a rough sketch. The teacher picks the strokes of a hand-drawn figure; the server straightens the strokes, finds the
// corners, matches the corner-and-edge graph against the solids and plane figures, and answers with ranked guesses, proportions as
// starting dimensions, and which drawn edges are the length, width and height (so the pop-up can colour an edge when its field is chosen).
import { l4Service, wbState, sceneOf } from '../../lib/l4.js';
import { analyseDiagram } from '../../../frontend/js/room/board/lib/recognize.js';

export function describe(objs) {
  const a = analyseDiagram(objs);
  const seg = i =>
    a.graph
      ? [a.graph.verts[a.graph.edges[i].a].p, a.graph.verts[a.graph.edges[i].b].p].map(p => [
          Math.round(p[0] * 10) / 10,
          Math.round(p[1] * 10) / 10,
        ])
      : null;
  return {
    reason: a.reason,
    bbox: a.bbox,
    corners: a.graph ? a.graph.verts.length : 0,
    edges: a.graph ? a.graph.edges.length : 0,
    candidates: a.candidates.slice(0, 6).map(c => ({
      kind: c.kind,
      shape: c.shape,
      score: Math.round(c.score * 100) / 100,
      dims: c.dims,
      note: c.note,
      tag: c.tag,
      roles: c.roles
        ? Object.fromEntries(Object.entries(c.roles).map(([k, v]) => [k, v.map(seg)]))
        : undefined,
    })),
  };
}
export default l4Service({
  id: 'l4-recognize',
  code: 'L4-005',
  order: 7205,
  text: 'Reading a rough sketch: strokes straightened, corners found, matched to solids and plane figures with starting dimensions and edge roles',
  routes(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/l4/recognize', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { page: 'str:1..20', ids: 'arr:1..300' });
      const s = wbState(ctx, r.session.id);
      const page = s.pages.find(p => p.id === b.page);
      if (!page) throw new ctx.HttpError(404, 'page_not_found');
      const scene = sceneOf(page);
      const objs = b.ids
        .filter(x => typeof x === 'string')
        .map(x => scene.map[x])
        .filter(Boolean);
      if (!objs.length) throw new ctx.HttpError(404, 'nothing_selected');
      return describe(objs);
    });
  },
});
