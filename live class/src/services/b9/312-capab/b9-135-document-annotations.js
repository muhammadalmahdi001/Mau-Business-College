// B9-135: highlights, notes and ink on pages of class files, in layers with their own visibility (LC-169).
import { multi, sget, act, b9t, esc, mine } from '../../../lib/b9.js';
const KINDS = ['highlight', 'note', 'ink'],
  LAYERS = ['trainer', 'class', 'private'];
const visible = (ctx, a, u) => a.layer === 'trainer' || a.layer === 'class' || a.userId === u.id;
export default multi({
  id: 'document-annotations',
  code: 'B9-135',
  group: 'cap9',
  order: 2135,
  who: ['student', 'trainer', 'admin'],
  st: 'P',
  limit:
    'Server rules, SVG export and the drag-to-highlight overlay are tested in real Chromium on a plain element. Rendering a PDF page underneath is not part of the build, so a viewer must be added to show the pages.',
  liveGlobal: 'live/b9-135-annotate.js',
  closes: {
    'LC-169': [
      'P',
      'Annotation layers, visibility rules, limits and SVG export are implemented on the server; PDF rendering itself is outside the build',
    ],
  },
  name: 'Document annotations: highlights and notes in trainer, class and private layers',
  summary:
    'Anyone with access to a class file can add a highlight (rectangle), a note (point and text of up to 500 characters) or an ink stroke (up to 500 points) on a page, in a layer. The trainer layer can only be written by staff and is seen by everyone; the class layer is shared and written by anyone in the class (staff may remove any, people their own); the private layer is seen only by its owner. Positions are fractions of the page (0 to 1) so they survive any zoom. Each person may keep 200 annotations per file. “Export SVG” returns one page’s visible annotations as an overlay at a chosen pixel size.',
  actions: [
    sget(
      'List',
      '/api/v1/b9/cap/annotations',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'page', label: 'Page' },
          { key: 'kind', label: 'Kind' },
          { key: 'layer', label: 'Layer' },
          { key: 'by', label: 'By' },
          { key: 'text', label: 'Text' },
        ],
        note: 'summary',
      },
      {
        who: ['student', 'trainer', 'admin'],
        fields: [{ name: 'materialId', label: 'File id', type: 'text' }],
      },
    ),
    act(
      'add',
      'Add annotation',
      'POST',
      '/api/v1/b9/cap/annotations',
      { type: 'kv', path: 'result' },
      {
        who: ['student', 'trainer', 'admin'],
        fields: [
          { name: 'materialId', label: 'File id', type: 'text' },
          { name: 'page', label: 'Page', type: 'number' },
          { name: 'kind', label: 'Kind (highlight/note/ink)', type: 'text' },
          { name: 'layer', label: 'Layer (trainer/class/private)', type: 'text' },
          { name: 'x', label: 'x (0-1)', type: 'number' },
          { name: 'y', label: 'y (0-1)', type: 'number' },
          { name: 'w', label: 'width (0-1)', type: 'number', optional: true },
          { name: 'h', label: 'height (0-1)', type: 'number', optional: true },
          { name: 'text', label: 'Text', type: 'text', optional: true },
        ],
      },
    ),
    sget(
      'Export SVG',
      '/api/v1/b9/cap/annotations/svg',
      { type: 'download', file: 'annotations.svg' },
      {
        who: ['student', 'trainer', 'admin'],
        fields: [
          { name: 'materialId', label: 'File id', type: 'text' },
          { name: 'page', label: 'Page', type: 'number' },
          { name: 'width', label: 'Width px', type: 'number', default: 800, optional: true },
          { name: 'height', label: 'Height px', type: 'number', default: 1000, optional: true },
        ],
      },
    ),
  ],
  routes(ctx) {
    const T = () => b9t(ctx)('annot');
    const mat = (r, id) => {
      const m = ctx.db.t('materials').get(String(id || ''));
      if (!m) throw new ctx.HttpError(404, 'material_not_found');
      const s = ctx.db.t('sessions').get(m.sessionId);
      if (!s) throw new ctx.HttpError(404, 'session_not_found');
      if (
        !(r.user.role === 'student'
          ? ctx.kit.rosterOf(s).includes(r.user.id)
          : r.user.role === 'admin' || mine(ctx, r, s))
      )
        throw new ctx.HttpError(403, 'no_access_to_file');
      return m;
    };
    const list = (r, id, page) =>
      T().where(
        a => a.materialId === id && (page === undefined || a.page === page) && visible(ctx, a, r.user),
      );
    ctx.route('GET', '/api/v1/b9/cap/annotations', { need: 'any' }, r => {
      const m = mat(r, r.query.materialId);
      const rows = list(r, m.id)
        .sort((a, b) => a.page - b.page || a.createdAt - b.createdAt)
        .map(a => ({
          id: a.id,
          page: a.page,
          kind: a.kind,
          layer: a.layer,
          by: ctx.kit.userName(a.userId),
          text: a.text || '',
          rect: a.rect,
          points: a.points,
        }));
      return { rows, summary: `${rows.length} annotation(s) visible to you.` };
    });
    ctx.route('POST', '/api/v1/b9/cap/annotations', { need: 'any', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        materialId: 'str:3..64',
        page: 'int:1..5000',
        kind: 'enum:' + KINDS.join('|'),
        layer: 'enum:' + LAYERS.join('|'),
        x: 'num:0..1',
        y: 'num:0..1',
        w: 'num:0..1?',
        h: 'num:0..1?',
        text: 'str:0..500?',
        points: 'arr:0..500?',
      });
      const m = mat(r, b.materialId);
      if (b.layer === 'trainer' && r.user.role === 'student')
        throw new ctx.HttpError(403, 'trainer_layer_is_staff_only');
      if (b.kind === 'highlight' && !(b.w > 0 && b.h > 0))
        throw new ctx.HttpError(400, 'highlight_needs_w_and_h');
      if (b.kind === 'note' && !b.text) throw new ctx.HttpError(400, 'note_needs_text');
      if (b.kind === 'ink') {
        if (!Array.isArray(b.points) || b.points.length < 2) throw new ctx.HttpError(400, 'ink_needs_points');
        if (
          !b.points.every(
            p =>
              Array.isArray(p) && p.length === 2 && p.every(v => typeof v === 'number' && v >= 0 && v <= 1),
          )
        )
          throw new ctx.HttpError(400, 'ink_points_out_of_range');
      }
      if (b.x + (b.w || 0) > 1.0001 || b.y + (b.h || 0) > 1.0001)
        throw new ctx.HttpError(400, 'rectangle_outside_page');
      if (T().count(a => a.materialId === m.id && a.userId === r.user.id) >= 200)
        throw new ctx.HttpError(409, 'annotation_limit_reached');
      const row = T().insert({
        materialId: m.id,
        page: b.page,
        kind: b.kind,
        layer: b.layer,
        userId: r.user.id,
        rect: { x: b.x, y: b.y, w: b.w || 0, h: b.h || 0 },
        text: b.text || '',
        points: b.points || null,
      });
      return { result: { id: row.id } };
    });
    ctx.route('DELETE', '/api/v1/b9/cap/annotations/:id', { need: 'any' }, r => {
      const a = T().get(r.params.id);
      if (!a) throw new ctx.HttpError(404, 'annotation_not_found');
      if (a.userId !== r.user.id && r.user.role === 'student') throw new ctx.HttpError(403, 'not_yours');
      if (a.userId !== r.user.id && a.layer === 'private') throw new ctx.HttpError(403, 'private_layer');
      T().remove(a.id);
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/b9/cap/annotations/svg', { need: 'any' }, r => {
      const m = mat(r, r.query.materialId);
      const page = Math.max(1, +r.query.page || 1),
        W = Math.min(4000, Math.max(100, +r.query.width || 800)),
        H = Math.min(4000, Math.max(100, +r.query.height || 1000));
      const col = { trainer: '#d33', class: '#27a', private: '#393' };
      const parts = list(r, m.id, page).map(a =>
        a.kind === 'highlight'
          ? `<rect x="${a.rect.x * W}" y="${a.rect.y * H}" width="${a.rect.w * W}" height="${a.rect.h * H}" fill="${col[a.layer]}" fill-opacity=".25" stroke="${col[a.layer]}"/>`
          : a.kind === 'note'
            ? `<g><circle cx="${a.rect.x * W}" cy="${a.rect.y * H}" r="7" fill="${col[a.layer]}"/><text x="${a.rect.x * W + 10}" y="${a.rect.y * H + 4}" font-size="13" fill="${col[a.layer]}">${esc(a.text)}</text></g>`
            : `<polyline fill="none" stroke="${col[a.layer]}" stroke-width="2" points="${a.points.map(p => `${p[0] * W},${p[1] * H}`).join(' ')}"/>`,
      );
      return {
        __raw: {
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join('')}</svg>`,
          headers: {
            'content-type': 'image/svg+xml; charset=utf-8',
            'content-disposition': 'attachment; filename="annotations.svg"',
          },
        },
      };
    });
  },
});
