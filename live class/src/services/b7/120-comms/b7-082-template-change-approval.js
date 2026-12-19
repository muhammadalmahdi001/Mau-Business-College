// B7-082: a change to a notification template is proposed, previewed with sample values, and only goes live when a different administrator approves it.
import { svc, get, act, tbl, kv, F, b7t } from '../../../lib/b7.js';
const vars = s => [...String(s).matchAll(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g)].map(m => m[1]);
const SAMPLE = { title: 'Database Systems', minutes: 10, time: '10:30', room: 'Lab 2' };
const render = (s, v) => String(s).replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (_, k) => v[k] ?? '?');
export default svc({
  id: 'template-change-approval',
  code: 'B7-082',
  closes: { 'LC-496': ['P', 'Two-person approval for notification wording; translations are not covered'] },
  group: 'comms7',
  order: 943,
  who: ['admin'],
  name: 'Template change approval: proposed wording previewed with sample values and approved by a second administrator',
  summary:
    'An administrator proposes new title and body for a notification type. Placeholders must be ones the current template already uses (no new data may be exposed). The preview is rendered with sample values. A different administrator approves; only then is the live template replaced (version incremented). Proposing and approving are ledgered.',
  actions: [
    act(
      'propose',
      'Propose a template change',
      'POST',
      '/api/v1/b7/comms/template-proposals',
      kv('proposal'),
      {
        who: ['admin'],
        fields: [
          F.text('type', 'Notification type (e.g. session.reminder)', { optional: false }),
          F.text('title', 'New title', { optional: false }),
          F.text('body', 'New body', { optional: false }),
        ],
      },
    ),
    get(
      'Proposals',
      '/api/v1/b7/comms/template-proposals',
      tbl(
        'rows',
        'type|Type',
        'status|Status',
        'previewTitle|Preview title',
        'previewBody|Preview body',
        'proposedBy|Proposed by',
        'id|Id',
      ),
      { who: ['admin'], auto: true },
    ),
    act('approve', 'Approve a proposal', 'POST', '/api/v1/b7/comms/template-proposals/approve', kv(), {
      who: ['admin'],
      confirm: 'Replace the live template?',
      fields: [F.text('id', 'Proposal id', { optional: false })],
    }),
  ],
  init(ctx) {
    const P = b7t(ctx)('tpl_proposals');
    const live = () => ctx.db.t('kv').get('templates');
    ctx.route('POST', '/api/v1/b7/comms/template-proposals', { need: 'admin', status: 201 }, r => {
      const b = ctx.validate(r.body, { type: 'str:3..60', title: 'str:3..100', body: 'str:3..400' });
      const cur = live()?.v?.[b.type];
      if (!cur) throw new ctx.HttpError(404, 'template_type_unknown');
      const allowed = new Set([...vars(cur.title), ...vars(cur.body)]);
      const extra = [...new Set([...vars(b.title), ...vars(b.body)])].filter(v => !allowed.has(v));
      if (extra.length)
        throw new ctx.HttpError(422, 'unknown_placeholders', { extra, allowed: [...allowed] });
      const row = P.insert({
        type: b.type,
        title: b.title,
        body: b.body,
        status: 'pending',
        proposedBy: r.user.id,
        previewTitle: render(b.title, SAMPLE),
        previewBody: render(b.body, SAMPLE),
      });
      ctx.log.audit(r, 'b7.template.proposed', { type: b.type }, row.id);
      return { proposal: row };
    });
    ctx.route('GET', '/api/v1/b7/comms/template-proposals', { need: 'admin' }, () => ({
      rows: P.all()
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 50)
        .map(x => ({ ...x, proposedBy: ctx.kit.userName(x.proposedBy) })),
    }));
    ctx.route('POST', '/api/v1/b7/comms/template-proposals/approve', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { id: 'str:3..80' });
      const p = P.get(b.id);
      if (!p || p.status !== 'pending') throw new ctx.HttpError(404, 'proposal_not_pending');
      if (p.proposedBy === r.user.id) throw new ctx.HttpError(403, 'second_administrator_required');
      const row = live();
      const cur = row.v[p.type];
      row.v[p.type] = { v: (cur?.v || 0) + 1, title: p.title, body: p.body };
      ctx.db.t('kv').update('templates', { v: row.v });
      P.update(p.id, { status: 'approved', approvedBy: r.user.id, approvedAt: Date.now() });
      ctx.log.audit(r, 'b7.template.approved', { type: p.type, version: row.v[p.type].v }, p.id);
      return { type: p.type, version: row.v[p.type].v };
    });
  },
});
