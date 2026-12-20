// B12-012 (LC-344): links from a live class to lessons in the college LMS. The LMS keeps owning the lessons; this service only holds references. Administrators register the LMS origins that may be linked (and an optional URL template so a plain lesson id is enough). Staff attach links to a class or session; students open them through a tracked redirect, never a raw link, so an unlisted or changed origin can never be followed. Links can be checked for reachability.
import { multi, sget, act } from '../../../lib/b12.js';
const MAXLINKS = 40;
export default multi({
  id: 'lms-lesson-links',
  code: 'B12-012',
  group: 'content12',
  order: 6012,
  scope: 'session',
  who: ['staff', 'member', 'admin'],
  st: 'B',
  closes: {
    'LC-344': [
      'B',
      'Lesson links to the college LMS: origin allow-list, id-to-URL template, per-class links, tracked redirect, reachability check; the LMS content itself stays in the LMS (no content integration is claimed)',
    ],
  },
  name: 'LMS lesson links',
  limit:
    'Only references are held. Pulling LMS content into the classroom or reading progress back from the LMS needs an LMS API and is not part of this service.',
  summary:
    'Pick the lessons your learners should do before or after a class. Give a link or just a lesson id; the system builds the address from the college LMS template. Only web addresses on the LMS origins an administrator approved are accepted. Students open lessons through the class page, which records that they did. “Check links” tells you if any lesson address no longer answers.',
  actions: [
    sget(
      'Lesson links of this class',
      '/api/v1/sessions/:sid/b12/lms-links',
      { type: 'table', path: 'links', columns: ['title', 'when', 'host', 'opens', 'health'] },
      { who: ['member'], auto: true },
    ),
    act(
      'add',
      'Add lesson link',
      'POST',
      '/api/v1/sessions/:sid/b12/lms-links',
      { type: 'kv' },
      {
        who: ['staff'],
        fields: [
          { name: 'title', type: 'text', label: 'Title' },
          { name: 'url', type: 'text', label: 'Lesson address (or leave empty and give an id)' },
          { name: 'lessonId', type: 'text', label: 'Lesson id (uses the LMS template)' },
          { name: 'when', type: 'text', label: 'before, during or after' },
        ],
      },
    ),
    act(
      'check',
      'Check links',
      'POST',
      '/api/v1/sessions/:sid/b12/lms-links/check',
      { type: 'kv' },
      { who: ['staff'] },
    ),
    act(
      'remove',
      'Remove',
      'DELETE',
      '/api/v1/sessions/:sid/b12/lms-links/:id',
      { type: 'kv' },
      { who: ['staff'] },
    ),
    sget('LMS origins', '/api/v1/b12/lms/config', { type: 'kv', path: 'result' }, { who: ['admin'] }),
    act(
      'config',
      'Set LMS origins',
      'PUT',
      '/api/v1/b12/lms/config',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        fields: [
          {
            name: 'origins',
            type: 'text',
            label: 'Allowed origins, comma separated (https://lms.example.ac.ke)',
          },
          { name: 'template', type: 'text', label: 'Lesson URL template with {id}' },
        ],
      },
    ),
  ],
  routes(ctx) {
    const L = () => ctx.db.t('b12_lms_links');
    const cfg = ctx.kit.cfg('lms-links', { origins: [], template: '' });
    const originOf = u => {
      try {
        const x = new URL(u);
        return (x.protocol === 'https:' ||
          (x.protocol === 'http:' &&
            ['localhost', '127.0.0.1'].includes(x.hostname) &&
            process.env.NODE_ENV !== 'production')) &&
          !x.username &&
          !x.password
          ? x.origin
          : null;
      } catch {
        return null;
      }
    };
    const resolve = b => {
      const c = cfg.get();
      let url = b.url;
      if (!url && b.lessonId) {
        if (!c.template) throw new ctx.HttpError(400, 'no_lms_template_configured');
        if (!/^[A-Za-z0-9._~-]{1,80}$/.test(b.lessonId)) throw new ctx.HttpError(400, 'bad_lesson_id');
        url = c.template.replace('{id}', encodeURIComponent(b.lessonId));
      }
      if (!url) throw new ctx.HttpError(400, 'url_or_lessonId_required');
      const o = originOf(url);
      if (!o) throw new ctx.HttpError(400, 'url_must_be_https');
      if (!c.origins.includes(o))
        throw new ctx.HttpError(400, 'origin_not_approved', { origin: o, approved: c.origins });
      return { url: new URL(url).href, origin: o };
    };
    const view = (l, r) => ({
      id: l.id,
      title: l.title,
      when: l.when,
      host: new URL(l.url).host,
      opens: ctx.rbac.isStaff(r) ? l.opens : undefined,
      health: l.health || 'unchecked',
      checkedAt: l.checkedAt || null,
      open: `/api/v1/sessions/${l.sessionId}/b12/lms-links/${l.id}/open`,
    });
    ctx.route('GET', '/api/v1/b12/lms/config', { need: 'admin' }, () => ({ result: cfg.get() }));
    ctx.route('PUT', '/api/v1/b12/lms/config', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { origins: 'str:0..1000', template: 'str:0..300?' });
      const origins = [
        ...new Set(
          b.origins
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
            .map(s => {
              const o = originOf(s);
              if (!o || o !== s.replace(/\/$/, '')) throw new ctx.HttpError(400, 'bad_origin', { value: s });
              return o;
            }),
        ),
      ];
      if (
        b.template &&
        (!b.template.includes('{id}') || !origins.includes(originOf(b.template.replace('{id}', 'x')) || ''))
      )
        throw new ctx.HttpError(400, 'template_needs_{id}_and_an_approved_origin');
      const v = cfg.set({ origins, template: b.template || '' });
      ctx.log.audit(r, 'lms.config', { origins });
      return { result: v };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b12/lms-links', { need: 'access' }, r => ({
      links: L()
        .where(l => l.sessionId === r.session.id)
        .sort((a, b) => a.order - b.order)
        .map(l => view(l, r)),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/b12/lms-links', { need: 'staff', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        title: 'str:3..120',
        url: 'str:8..500?',
        lessonId: 'str:1..80?',
        when: 'enum:before|during|after?',
      });
      if (L().count(l => l.sessionId === r.session.id) >= MAXLINKS)
        throw new ctx.HttpError(409, 'too_many_links');
      const { url, origin } = resolve(b);
      if (L().find(l => l.sessionId === r.session.id && l.url === url))
        throw new ctx.HttpError(409, 'link_already_added');
      const l = L().insert({
        sessionId: r.session.id,
        title: b.title,
        url,
        origin,
        when: b.when || 'before',
        order: L().count(x => x.sessionId === r.session.id),
        opens: 0,
        openedBy: [],
        health: null,
        addedBy: r.user.id,
      });
      ctx.log.audit(r, 'lms.link_added', { title: b.title, host: new URL(url).host }, l.id);
      return { link: view(l, r) };
    });
    ctx.route('DELETE', '/api/v1/sessions/:sid/b12/lms-links/:id', { need: 'staff' }, r => {
      const l = L().get(r.params.id);
      if (!l || l.sessionId !== r.session.id) throw new ctx.HttpError(404, 'link_not_found');
      L().remove(l.id);
      ctx.log.audit(r, 'lms.link_removed', { title: l.title }, l.id);
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b12/lms-links/:id/open', { need: 'access' }, r => {
      const l = L().get(r.params.id);
      if (!l || l.sessionId !== r.session.id) throw new ctx.HttpError(404, 'link_not_found');
      if (!cfg.get().origins.includes(l.origin)) throw new ctx.HttpError(410, 'origin_no_longer_approved');
      if (!l.openedBy.includes(r.user.id))
        L().update(l.id, { openedBy: [...l.openedBy, r.user.id], opens: l.opens + 1 });
      ctx.audit.append({
        type: 'lms.link_opened',
        sessionId: l.sessionId,
        actorId: r.user.id,
        actorRole: r.user.role,
        targetId: l.id,
        payload: { host: new URL(l.url).host },
      });
      return {
        __raw: {
          status: 302,
          body: '',
          headers: { location: l.url, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
        },
      };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b12/lms-links/check', { need: 'staff' }, async r => {
      const out = [];
      for (const l of L().where(x => x.sessionId === r.session.id)) {
        let h = 'ok';
        try {
          const x = await fetch(l.url, {
            method: 'HEAD',
            redirect: 'manual',
            signal: AbortSignal.timeout(6000),
          });
          h =
            x.status >= 400
              ? 'broken (' + x.status + ')'
              : x.status >= 300
                ? cfg.get().origins.includes(originOf(x.headers.get('location') || '') || '') ||
                  x.headers.get('location')?.startsWith('/')
                  ? 'ok'
                  : 'redirects away'
                : 'ok';
        } catch {
          h = 'unreachable';
        }
        L().update(l.id, { health: h, checkedAt: Date.now() });
        out.push({ id: l.id, title: l.title, health: h });
      }
      return { checked: out.length, broken: out.filter(x => x.health !== 'ok'), links: out };
    });
  },
});
