export default {
  id: 'presentation-sync',
  order: 58,
  codes: {
    'LC-156': ['B', 'Share images and approved teaching files to the class'],
    'LC-158': ['B', 'Synchronised presentation page changes'],
    'LC-159': ['B', 'Slide navigation (next/prev/goto)'],
    'LC-154': ['P', 'Presentation sharing as PDF export of slides', 'No in-browser PPTX renderer'],
    'LC-155': ['P', 'PDF sharing with browser PDF viewer page sync', 'Relies on browser PDF viewer (#page=)'],
    'LC-157': ['P', 'Presentation viewer for PDF/images', 'No custom renderer or annotation layer'],
  },
  init(ctx) {
    const st = sid =>
      ctx.sstate(sid, 'presentation', { materialId: null, version: null, ext: null, page: 1, title: null });
    ctx.route('POST', '/api/v1/sessions/:sid/presentation/open', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { materialId: 'str:1..64' });
      const m = ctx.db.t('materials').get(b.materialId);
      if (!m || m.sessionId !== r.session.id || m.status !== 'published')
        throw new ctx.HttpError(404, 'material_not_found');
      const ver = m.versions.at(-1);
      if (!['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ver.ext))
        throw new ctx.HttpError(415, 'only_pdf_and_images_can_be_presented');
      const s = st(r.session.id);
      Object.assign(s, { materialId: m.id, version: ver.v, ext: ver.ext, page: 1, title: m.title });
      ctx.save();
      ctx.log.audit(r, 'presentation.opened', { materialId: m.id, version: ver.v, sha256: ver.sha256 }, m.id);
      ctx.rt.publish(r.session.id, 'presentation.state', s);
      return s;
    });
    ctx.route('POST', '/api/v1/sessions/:sid/presentation/page', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { page: 'int:1..2000' });
      const s = st(r.session.id);
      if (!s.materialId) throw new ctx.HttpError(409, 'no_presentation');
      s.page = b.page;
      ctx.save();
      ctx.rt.publish(r.session.id, 'presentation.state', s);
      return s;
    });
    ctx.route('POST', '/api/v1/sessions/:sid/presentation/close', { need: 'staff' }, r => {
      const s = st(r.session.id);
      Object.assign(s, { materialId: null, version: null, ext: null, page: 1, title: null });
      ctx.save();
      ctx.rt.publish(r.session.id, 'presentation.state', s);
      return s;
    });
    ctx.route('GET', '/api/v1/sessions/:sid/presentation', { need: 'member' }, r => st(r.session.id));
  },
};
