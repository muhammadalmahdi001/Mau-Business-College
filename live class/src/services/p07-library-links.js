export default {
  id: 'library-links',
  order: 57.2,
  codes: {
    'LC-337': ['B', 'Links to approved digital-library resources (https + admin domain allow-list)'],
    'LC-344': [
      'P',
      'Links to later LMS lessons by URL only',
      'Same allow-list mechanism; no LMS ownership by this subsystem (by design)',
    ],
  },
  init(ctx) {
    const L = () => ctx.db.t('library_links');
    ctx.route('POST', '/api/v1/sessions/:sid/library-links', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, { title: 'str:3..120', url: 'str:10..400' });
      let u;
      try {
        u = new URL(b.url);
      } catch {
        throw new ctx.HttpError(400, 'invalid_url');
      }
      if (u.protocol !== 'https:') throw new ctx.HttpError(400, 'https_required');
      if (!ctx.sysconf.libraryDomains.some(d => u.hostname === d || u.hostname.endsWith('.' + d)))
        throw new ctx.HttpError(403, 'domain_not_approved', { approved: ctx.sysconf.libraryDomains });
      return { link: L().insert({ sessionId: r.session.id, title: b.title, url: u.href, by: r.user.id }) };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/library-links', { need: 'access' }, r => ({
      links: L().where(l => l.sessionId === r.session.id),
    }));
    ctx.route('DELETE', '/api/v1/sessions/:sid/library-links/:id', { need: 'teaching' }, r => {
      const l = L().get(r.params.id);
      if (!l || l.sessionId !== r.session.id) throw new ctx.HttpError(404, 'link_not_found');
      L().remove(l.id);
      return { ok: true };
    });
  },
};
