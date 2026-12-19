// L7-002: shared class notes everyone can write in. Unlike the trainer's shared notes (staff write, learners read), these pages
// are opened by the trainer for learners to edit together, for example to build minutes or a group summary. Up to three pages;
// each save checks the version so two people cannot overwrite each other silently; the trainer can lock a page or export it.
const MAX_PAGES = 3,
  MAX_TEXT = 30000,
  KEEP = 30;

export default {
  id: 'l7-class-notes',
  order: 7302,
  group: 'l7',
  codes: {
    'L7-002': [
      'B',
      'Collaborative class notes: up to three pages learners can edit together, version-checked saves, trainer lock, history and export',
    ],
  },
  init(ctx) {
    const st = sid => ctx.sstate(sid, 'l7notes', () => ({ pages: [] }));
    const staff = r => ctx.rbac.isStaff(r) || r.access?.relation === 'assessor';
    const pageOf = (r, id) => {
      const p = st(r.session.id).pages.find(x => x.id === id);
      if (!p) throw new ctx.HttpError(404, 'page_not_found');
      return p;
    };
    const pub = (p, r) => ({
      id: p.id,
      title: p.title,
      text: p.text,
      version: p.version,
      open: p.open,
      locked: !!p.locked,
      updatedAt: p.updatedAt,
      updatedBy: p.updatedBy ? ctx.kit.userName(p.updatedBy) : null,
      editors: p.editors?.length || 0,
      canEdit: !p.locked && (staff(r) || (p.open && !!r.member)),
    });

    ctx.route('GET', '/api/v1/sessions/:sid/l7/notes', { need: 'access' }, r => ({
      pages: st(r.session.id).pages.map(p => pub(p, r)),
      max: MAX_PAGES,
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/l7/notes', { need: 'teaching', status: 201 }, r => {
      const s = st(r.session.id);
      if (s.pages.length >= MAX_PAGES) throw new ctx.HttpError(409, 'page_limit_reached');
      const b = ctx.validate(r.body, { title: 'str:1..60', open: 'bool?', text: 'str:0..30000?' });
      const p = {
        id: ctx.uid('np'),
        title: b.title,
        text: b.text || '',
        version: 1,
        open: b.open !== false,
        locked: false,
        updatedAt: Date.now(),
        updatedBy: r.user.id,
        editors: [r.user.id],
        history: [],
      };
      s.pages.push(p);
      ctx.save();
      ctx.log.audit(r, 'l7.notes.page_created', { title: p.title }, p.id);
      ctx.rt.publish(r.session.id, 'l7.notes', { pageId: p.id, version: p.version });
      return { page: pub(p, r) };
    });
    ctx.route('PUT', '/api/v1/sessions/:sid/l7/notes/:pid', { need: 'member' }, r => {
      const p = pageOf(r, r.params.pid);
      const b = ctx.validate(r.body, { text: `str:0..${MAX_TEXT}`, version: 'int:0..1000000' });
      if (p.locked) throw new ctx.HttpError(423, 'page_locked');
      if (!staff(r) && !p.open) throw new ctx.HttpError(403, 'page_not_open_to_learners');
      if (r.member.state === 'suspended') throw new ctx.HttpError(403, 'suspended');
      if (b.version !== p.version)
        throw new ctx.HttpError(409, 'version_conflict', { version: p.version, text: p.text });
      p.history.push({ v: p.version, text: p.text, by: p.updatedBy, at: p.updatedAt });
      if (p.history.length > KEEP) p.history.shift();
      Object.assign(p, { text: b.text, version: p.version + 1, updatedAt: Date.now(), updatedBy: r.user.id });
      p.editors = [...new Set([...(p.editors || []), r.user.id])];
      ctx.save();
      ctx.rt.publish(r.session.id, 'l7.notes', { pageId: p.id, version: p.version, by: r.user.id });
      return { version: p.version, updatedAt: p.updatedAt };
    });
    ctx.route('PATCH', '/api/v1/sessions/:sid/l7/notes/:pid', { need: 'teaching' }, r => {
      const p = pageOf(r, r.params.pid);
      const b = ctx.validate(r.body, { title: 'str:1..60?', open: 'bool?', locked: 'bool?' });
      for (const k of ['title', 'open', 'locked']) if (b[k] !== undefined) p[k] = b[k];
      ctx.save();
      ctx.log.audit(r, 'l7.notes.page_changed', b, p.id);
      ctx.rt.publish(r.session.id, 'l7.notes', { pageId: p.id, version: p.version });
      return { page: pub(p, r) };
    });
    ctx.route('DELETE', '/api/v1/sessions/:sid/l7/notes/:pid', { need: 'teaching' }, r => {
      const s = st(r.session.id);
      const p = pageOf(r, r.params.pid);
      s.pages = s.pages.filter(x => x.id !== p.id);
      ctx.save();
      ctx.log.audit(r, 'l7.notes.page_deleted', { title: p.title }, p.id);
      ctx.rt.publish(r.session.id, 'l7.notes', { pageId: p.id, deleted: true });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l7/notes/:pid/history', { need: 'teaching' }, r => {
      const p = pageOf(r, r.params.pid);
      return {
        versions: [...p.history].reverse().map(h => ({
          version: h.v,
          chars: h.text.length,
          by: h.by ? ctx.kit.userName(h.by) : null,
          at: h.at,
          text: h.text,
        })),
      };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l7/notes/:pid/restore', { need: 'teaching' }, r => {
      const p = pageOf(r, r.params.pid);
      const b = ctx.validate(r.body, { version: 'int:1..1000000' });
      const h = p.history.find(x => x.v === b.version);
      if (!h) throw new ctx.HttpError(404, 'version_not_kept');
      p.history.push({ v: p.version, text: p.text, by: p.updatedBy, at: p.updatedAt });
      Object.assign(p, { text: h.text, version: p.version + 1, updatedAt: Date.now(), updatedBy: r.user.id });
      ctx.save();
      ctx.log.audit(r, 'l7.notes.restored', { from: b.version }, p.id);
      ctx.rt.publish(r.session.id, 'l7.notes', { pageId: p.id, version: p.version });
      return { version: p.version };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l7/notes/:pid/contributors', { need: 'teaching' }, r => {
      const p = pageOf(r, r.params.pid);
      const count = new Map();
      for (const h of p.history) if (h.by) count.set(h.by, (count.get(h.by) || 0) + 1);
      if (p.updatedBy) count.set(p.updatedBy, (count.get(p.updatedBy) || 0) + 1);
      return {
        contributors: [...count]
          .map(([u, n]) => ({ userId: u, name: ctx.kit.userName(u), saves: n }))
          .sort((a, b) => b.saves - a.saves),
      };
    });
  },
};
