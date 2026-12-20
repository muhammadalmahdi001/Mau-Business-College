// L4-008: the trainer's own library. A good diagram or a whole prepared page is saved once and dropped into any later lesson, in any class.
// Private to the trainer. Objects get new ids when inserted, so the same drawing can be placed many times.
import { l4Service, wbState, sceneOf, pushOps, newId } from '../../lib/l4.js';
import {
  cleanObject,
  boundsOfMany,
  moveObject,
  SceneError,
} from '../../../frontend/js/room/board/lib/scene.js';

export default l4Service({
  id: 'l4-library',
  code: 'L4-008',
  order: 7208,
  text: 'Trainer library: save objects or a whole page once, reuse in any later lesson (private, new ids on insert)',
  routes(ctx, T) {
    const MAX_ITEMS = 100,
      MAX_OBJ = 1500;
    ctx.route('POST', '/api/v1/sessions/:sid/l4/library', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        name: 'str:1..80',
        page: 'str:1..20',
        ids: 'arr:..1500?',
        tags: 'arr:..8?',
      });
      if (T('library').count(x => x.owner === r.user.id) >= MAX_ITEMS)
        throw new ctx.HttpError(409, 'library_full');
      const s = wbState(ctx, r.session.id);
      const page = s.pages.find(p => p.id === b.page);
      if (!page) throw new ctx.HttpError(404, 'page_not_found');
      const scene = sceneOf(page);
      const pick = b.ids?.length
        ? b.ids.map(x => scene.map[x]).filter(Boolean)
        : scene.order.map(x => scene.map[x]);
      if (!pick.length) throw new ctx.HttpError(422, 'nothing_to_save');
      if (pick.length > MAX_OBJ) throw new ctx.HttpError(413, 'too_many_objects');
      const objects = pick.map(o => {
        const { by, ts, id, ...rest } = o;
        return rest;
      });
      const row = T('library').insert({
        owner: r.user.id,
        name: b.name,
        kind: b.ids?.length ? 'snippet' : 'page',
        objects,
        tags: (b.tags || []).map(t => String(t).slice(0, 24)),
        ts: Date.now(),
      });
      return { id: row.id, count: objects.length };
    });
    ctx.route('GET', '/api/v1/l4/library', { need: 'trainer' }, r => ({
      items: T('library')
        .where(x => x.owner === r.user.id)
        .sort((a, b) => b.ts - a.ts)
        .map(x => ({
          id: x.id,
          name: x.name,
          kind: x.kind,
          count: x.objects.length,
          tags: x.tags,
          ts: x.ts,
        })),
    }));
    ctx.route('DELETE', '/api/v1/l4/library/:id', { need: 'trainer' }, r => {
      const x = T('library').get(r.params.id);
      if (!x || x.owner !== r.user.id) throw new ctx.HttpError(404, 'not_found');
      T('library').remove(x.id);
      return { ok: true };
    });
    // thumbnail data for the picker: where each object is, so the browser can draw a small preview
    ctx.route('GET', '/api/v1/l4/library/:id', { need: 'trainer' }, r => {
      const x = T('library').get(r.params.id);
      if (!x || x.owner !== r.user.id) throw new ctx.HttpError(404, 'not_found');
      return { item: x };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l4/library/:id/insert', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, { page: 'str:1..20', x: 'num?', y: 'num?' });
      const item = T('library').get(r.params.id);
      if (!item || item.owner !== r.user.id) throw new ctx.HttpError(404, 'not_found');
      const s = wbState(ctx, r.session.id);
      const page = s.pages.find(p => p.id === b.page);
      if (!page) throw new ctx.HttpError(404, 'page_not_found');
      const map = new Map();
      const fresh = item.objects.map(o => {
        const id = newId('l');
        map.set(o.id, id);
        return { ...o, id };
      });
      let objs;
      try {
        objs = fresh.map(o => cleanObject({ ...o, by: r.user.id }));
      } catch (e) {
        if (e instanceof SceneError) throw new ctx.HttpError(422, 'saved_item_invalid', { code: e.code });
        throw e;
      }
      if (b.x !== undefined && b.y !== undefined) {
        const bb = boundsOfMany(objs);
        const dx = b.x - (bb.x + bb.w / 2),
          dy = b.y - (bb.y + bb.h / 2);
        objs = objs.map(o => moveObject(o, dx, dy));
      }
      const groupMap = new Map();
      objs = objs.map(o =>
        o.g ? { ...o, g: groupMap.get(o.g) || (groupMap.set(o.g, newId('g')), groupMap.get(o.g)) } : o,
      );
      for (let i = 0; i < objs.length; i += 150)
        pushOps(
          ctx,
          r,
          s,
          page,
          objs.slice(i, i + 150).map(o => ({ t: 'add', o })),
        );
      return { ids: objs.map(o => o.id) };
    });
  },
});
