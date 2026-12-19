// B4-088: checks notification templates for unknown placeholders, length limits and missing mandatory templates.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'template-linter',
  code: 'B4-088',
  group: 'comms2',
  order: 333,
  who: ['admin'],
  name: 'Notification template linter: placeholders, lengths, mandatory types',
  summary:
    'Reads the stored notification templates and reports: placeholders other than the variables the sender supplies (title, minutes), titles over 100 or bodies over 400 characters, empty text, and mandatory notice types (cancelled, rescheduled) that have no template. Also renders each template with sample values.',
  actions: [
    get(
      'Lint templates',
      '/api/v1/b4/comms/template-lint',
      tbl('templates', 'type|Type', 'version|Version', 'problems|Problems', 'sample|Rendered sample'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const OK = new Set(['title', 'minutes']);
    const MAND = ['session.cancelled', 'session.rescheduled'];
    ctx.route('GET', '/api/v1/b4/comms/template-lint', { need: 'admin' }, r => {
      const tpl = ctx.db.t('kv').get('templates')?.v || {};
      const rows = Object.entries(tpl).map(([type, t]) => {
        const pr = [];
        const ph = [
          ...new Set(
            [...String(t.title).matchAll(/{{(\w+)}}/g), ...String(t.body).matchAll(/{{(\w+)}}/g)].map(
              m => m[1],
            ),
          ),
        ];
        for (const p of ph) if (!OK.has(p)) pr.push(`unknown placeholder {{${p}}}`);
        if (String(t.title).length > 100) pr.push('title over 100 chars');
        if (String(t.body).length > 400) pr.push('body over 400 chars');
        if (!String(t.title).trim() || !String(t.body).trim()) pr.push('empty text');
        const rend = s =>
          String(s).replace(
            /{{(\w+)}}/g,
            (_, k) => ({ title: 'Networking 101', minutes: '15' })[k] ?? '⚠' + k,
          );
        return {
          type,
          version: t.v,
          problems: pr.join('; ') || '—',
          sample: rend(t.title) + ' — ' + rend(t.body),
        };
      });
      for (const m of MAND)
        if (!tpl[m])
          rows.push({ type: m, version: null, problems: 'mandatory template missing', sample: '—' });
      return { templates: rows };
    });
  },
});
