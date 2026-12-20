export default {
  id: 'whiteboard',
  order: 43,
  codes: {
    'LC-160': ['B', 'Shared whiteboard with real-time op sync'],
    'LC-161': ['B', 'Freehand drawing'],
    'LC-162': ['B', 'Text, shapes, arrows, annotations'],
    'LC-163': ['B', 'Multiple whiteboard pages'],
    'LC-164': ['B', 'Clear with explicit confirmation (confirm=pageId) and pre-clear snapshot'],
    'LC-165': ['B', 'Trainer-controlled whiteboard permissions'],
    'LC-167': ['B', 'Versioned state changes and snapshots'],
    'LC-166': ['B', 'Export whiteboard page as SVG'],
    'LC-168': ['B', 'Virtual pointer'],
  },
  init(ctx) {
    const wb = sid =>
      ctx.sstate(sid, 'wb', () => ({
        pages: [{ id: 'p1', ops: [] }],
        current: 'p1',
        open: false,
        allow: [],
        version: 0,
      }));
    const can = (r, s) => ctx.rbac.isStaff(r) || s.open || s.allow.includes(r.user.id);
    const page = (s, id) => s.pages.find(p => p.id === id) || s.pages[0];
    ctx.route('GET', '/api/v1/sessions/:sid/wb', { need: 'member' }, r => {
      const s = wb(r.session.id);
      const staff = ctx.rbac.isStaff(r);
      const hide = o =>
        !staff && ['add', 'rep'].includes(o.t) && o.o?.state === 'pending' && o.by !== r.user.id;
      return {
        ...s,
        meta: undefined,
        turns: undefined,
        pages: s.pages.map(p => ({ ...p, ops: staff ? p.ops : p.ops.filter(o => !hide(o)) })),
        canDraw: can(r, s),
      };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/wb/op', { need: 'member' }, r => {
      const s = wb(r.session.id);
      if (!can(r, s)) throw new ctx.HttpError(403, 'whiteboard_not_permitted');
      const b = ctx.validate(r.body, { page: 'str:1..20', op: 'obj' });
      const o = b.op;
      if (!['stroke', 'text', 'rect', 'ellipse', 'arrow', 'line'].includes(o.t))
        throw new ctx.HttpError(400, 'op_type_invalid');
      if (o.t === 'stroke' && (!Array.isArray(o.pts) || o.pts.length > 2000))
        throw new ctx.HttpError(400, 'stroke_too_large');
      if (o.t === 'text' && String(o.text || '').length > 300) throw new ctx.HttpError(400, 'text_too_long');
      const p = page(s, b.page);
      if (p.ops.length >= 5000) throw new ctx.HttpError(413, 'page_full');
      const op = { ...o, by: r.user.id, v: ++s.version };
      p.ops.push(op);
      ctx.save();
      ctx.rt.publish(r.session.id, 'wb.op', { page: p.id, op });
      return { v: op.v };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/wb/page', { need: 'staff' }, r => {
      const s = wb(r.session.id);
      if (s.pages.length >= 20) throw new ctx.HttpError(400, 'too_many_pages');
      const p = { id: 'p' + (s.pages.length + 1), ops: [] };
      s.pages.push(p);
      s.current = p.id;
      s.version++;
      ctx.save();
      ctx.rt.publish(r.session.id, 'wb.page', { current: p.id, pages: s.pages.map(x => x.id) });
      return { page: p.id };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/wb/goto', { need: 'staff' }, r => {
      const s = wb(r.session.id);
      const b = ctx.validate(r.body, { page: 'str:1..20' });
      if (!s.pages.find(p => p.id === b.page)) throw new ctx.HttpError(404, 'page_not_found');
      s.current = b.page;
      ctx.save();
      ctx.rt.publish(r.session.id, 'wb.page', { current: b.page, pages: s.pages.map(x => x.id) });
      return { current: b.page };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/wb/clear', { need: 'staff' }, r => {
      const s = wb(r.session.id);
      const b = ctx.validate(r.body, { page: 'str:1..20', confirm: 'str:1..20' });
      if (b.confirm !== b.page) throw new ctx.HttpError(400, 'confirmation_mismatch');
      const p = page(s, b.page);
      ctx.db.t('wb_snapshots').insert({
        sessionId: r.session.id,
        page: p.id,
        ops: p.ops,
        version: s.version,
        reason: 'pre_clear',
        by: r.user.id,
        ts: Date.now(),
      });
      p.ops = [];
      s.version++;
      ctx.save();
      ctx.rt.publish(r.session.id, 'wb.cleared', { page: p.id });
      ctx.log.audit(r, 'whiteboard.cleared', { page: p.id });
      return { ok: true };
    });
    ctx.route('PUT', '/api/v1/sessions/:sid/wb/permissions', { need: 'staff' }, r => {
      const s = wb(r.session.id);
      const b = ctx.validate(r.body, { open: 'bool?', allow: 'arr:..30?' });
      if (b.open !== undefined) s.open = b.open;
      if (b.allow) s.allow = b.allow;
      ctx.save();
      ctx.rt.publish(r.session.id, 'wb.permissions', { open: s.open, allow: s.allow });
      return { open: s.open, allow: s.allow };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/wb/snapshot', { need: 'staff' }, r => {
      const s = wb(r.session.id);
      const snap = ctx.db.t('wb_snapshots').insert({
        sessionId: r.session.id,
        page: s.current,
        ops: page(s, s.current).ops.slice(),
        version: s.version,
        reason: 'manual',
        by: r.user.id,
        ts: Date.now(),
      });
      return { snapshotId: snap.id, version: s.version };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/wb/export', { need: 'member' }, r => {
      const s = wb(r.session.id);
      const p = page(s, r.query.page || s.current);
      const e = x =>
        String(x).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
      const num = v => Number(v) || 0;
      const els = p.ops
        .map(o =>
          o.t === 'stroke'
            ? `<polyline fill="none" stroke="${e(o.color || '#000')}" stroke-width="${num(o.w) || 2}" points="${o.pts.map(q => num(q[0]) + ',' + num(q[1])).join(' ')}"/>`
            : o.t === 'text'
              ? `<text x="${num(o.x)}" y="${num(o.y)}" fill="${e(o.color || '#000')}">${e(o.text)}</text>`
              : o.t === 'rect'
                ? `<rect x="${Math.min(num(o.x1), num(o.x2))}" y="${Math.min(num(o.y1), num(o.y2))}" width="${Math.abs(num(o.x2) - num(o.x1))}" height="${Math.abs(num(o.y2) - num(o.y1))}" fill="none" stroke="${e(o.color || '#000')}"/>`
                : o.t === 'ellipse'
                  ? `<ellipse cx="${(num(o.x1) + num(o.x2)) / 2}" cy="${(num(o.y1) + num(o.y2)) / 2}" rx="${Math.abs(num(o.x2) - num(o.x1)) / 2}" ry="${Math.abs(num(o.y2) - num(o.y1)) / 2}" fill="none" stroke="${e(o.color || '#000')}"/>`
                  : `<line x1="${num(o.x1)}" y1="${num(o.y1)}" x2="${num(o.x2)}" y2="${num(o.y2)}" stroke="${e(o.color || '#000')}" ${o.t === 'arrow' ? 'marker-end="url(#a)"' : ''}/>`,
        )
        .join('');
      ctx.log.audit(r, 'whiteboard.exported', { page: p.id });
      return {
        __raw: {
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540"><defs><marker id="a" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z"/></marker></defs><rect width="960" height="540" fill="#fff"/>${els}</svg>`,
          headers: {
            'content-type': 'image/svg+xml',
            'content-disposition': `attachment; filename="whiteboard-${p.id}.svg"`,
          },
        },
      };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/pointer', { need: 'member' }, r => {
      const s = wb(r.session.id);
      if (!can(r, s)) throw new ctx.HttpError(403, 'pointer_not_permitted');
      const b = ctx.validate(r.body, { x: 'num:0..1', y: 'num:0..1' });
      ctx.rt.publish(r.session.id, 'pointer', { userId: r.user.id, name: r.member.displayName, ...b });
      return { ok: true };
    });
  },
};
