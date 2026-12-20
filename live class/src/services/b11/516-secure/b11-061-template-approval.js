// B11-061: notification templates change only through a preview and a second person's approval (LC-496).
import { multi, sget, act, b11t } from '../../../lib/b11.js';
export const SAMPLE = {
  title: 'Computer Systems',
  minutes: 15,
  time: 'Mon 09:00',
  trainer: 'Ms Achieng',
  room: 'Room 3',
  reason: 'trainer unavailable',
  name: 'Amina',
};
export const render = (tpl, data = SAMPLE) =>
  String(tpl).replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (_, k) => (k in data ? String(data[k]) : '⟦' + k + '⟧'));
export const lint = (title, body) => {
  const issues = [];
  const vars = [...(title + body).matchAll(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g)].map(m => m[1]);
  const unknown = [...new Set(vars)].filter(v => !(v in SAMPLE));
  if (unknown.length) issues.push('unknown placeholder: ' + unknown.join(', '));
  if (/<[a-z][^>]*>/i.test(title + body)) issues.push('HTML is not allowed');
  if (/\bhttps?:\/\//i.test(body)) issues.push('links are not allowed in templates');
  if (title.length > 100 || body.length > 400) issues.push('too long');
  if (/(.)\1{9,}/.test(body)) issues.push('repeated characters');
  return issues;
};
export default multi({
  id: 'template-approval',
  code: 'B11-061',
  group: 'secure11',
  order: 4161,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-496': [
      'B',
      'Template changes are proposed, previewed with sample data, checked for unknown placeholders, HTML and links, and applied only after a different administrator approves',
    ],
  },
  name: 'Notification templates: preview, lint and second-person approval',
  summary:
    'An administrator proposes a new wording; the system shows exactly how it will read with sample data and warns about unknown placeholders, HTML and links. A different administrator must approve before it replaces the live wording (version number goes up). Rejected and applied proposals are kept.',
  actions: [
    sget(
      'Proposals',
      '/api/v1/b11/templates/proposals',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'type', label: 'Template' },
          { key: 'state', label: 'State' },
          { key: 'preview', label: 'Preview' },
          { key: 'proposedBy', label: 'By' },
        ],
      },
      { auto: true, who: ['admin'] },
    ),
    act(
      'propose',
      'Propose a change',
      'POST',
      '/api/v1/b11/templates/propose',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        fields: [
          { name: 'type', label: 'Template type' },
          { name: 'title', label: 'Title' },
          { name: 'body', label: 'Body' },
        ],
      },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    const live = () => ctx.db.t('kv').get('templates');
    ctx.route('POST', '/api/v1/b11/templates/propose', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { type: 'str:3..60', title: 'str:3..100', body: 'str:3..400' });
      if (!live().v[b.type]) throw new ctx.HttpError(404, 'unknown_template_type');
      const issues = lint(b.title, b.body);
      const row = T('template_proposals').insert({
        type: b.type,
        title: b.title,
        body: b.body,
        issues,
        state: issues.length ? 'blocked' : 'pending',
        proposedBy: r.user.id,
        ts: Date.now(),
      });
      return {
        result: {
          id: row.id,
          state: row.state,
          issues,
          preview: { title: render(b.title), body: render(b.body) },
          current: { title: render(live().v[b.type].title), body: render(live().v[b.type].body) },
        },
      };
    });
    ctx.route('GET', '/api/v1/b11/templates/proposals', { need: 'admin' }, () => ({
      result: {
        rows: T('template_proposals')
          .all()
          .sort((a, b) => b.ts - a.ts)
          .slice(0, 50)
          .map(x => ({
            id: x.id,
            type: x.type,
            state: x.state,
            preview: render(x.body),
            proposedBy: ctx.kit.userName(x.proposedBy),
          })),
      },
    }));
    ctx.route('POST', '/api/v1/b11/templates/proposals/:id/decide', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { approve: 'bool' });
      const p = T('template_proposals').get(r.params.id);
      if (!p) throw new ctx.HttpError(404, 'not_found');
      if (p.state !== 'pending') throw new ctx.HttpError(409, 'not_pending');
      if (p.proposedBy === r.user.id)
        throw new ctx.HttpError(403, 'second_person_required', {
          message: 'A different administrator must decide.',
        });
      if (!b.approve) {
        T('template_proposals').update(p.id, { state: 'rejected', decidedBy: r.user.id });
        ctx.log.audit(r, 'template.rejected', { type: p.type });
        return { result: { state: 'rejected' } };
      }
      const row = live();
      const cur = row.v[p.type];
      row.v[p.type] = { v: (cur?.v || 0) + 1, title: p.title, body: p.body };
      ctx.db.t('kv').update('templates', { v: row.v });
      T('template_proposals').update(p.id, {
        state: 'applied',
        decidedBy: r.user.id,
        appliedVersion: row.v[p.type].v,
      });
      ctx.log.audit(r, 'template.applied', { type: p.type, version: row.v[p.type].v });
      return { result: { state: 'applied', version: row.v[p.type].v } };
    });
  },
});
