// B7-004: every change made to an automation's settings is already in the ledger; this lists them with before/after and restores an earlier value.
import { svc, get, act, tbl, kv, F } from '../../../lib/b7.js';
export default svc({
  id: 'config-history-rollback',
  code: 'B7-004',
  closes: {
    'LC-498': [
      'P',
      'Stored settings changes can be reviewed and rolled back; environment variables are not covered',
    ],
  },
  group: 'ops7',
  order: 803,
  who: ['admin'],
  name: 'Settings history and rollback: who changed which automation setting, with one-step restore',
  summary:
    'Reads the ledger events written whenever an automation’s settings are saved, shows the before and after values and the person who saved them, and can put the earlier values back. A rollback is itself ledgered.',
  actions: [
    get(
      'Changes',
      '/api/v1/b7/ops/config-history',
      tbl(
        'rows',
        'ts|When|time',
        'automation|Automation',
        'actor|By',
        'changed|Changed keys',
        'eventId|Event',
      ),
      { auto: true, fields: [F.text('automation', 'Automation id')] },
    ),
    act(
      'rollback',
      'Restore the values before a change',
      'POST',
      '/api/v1/b7/ops/config-history/rollback',
      kv('config'),
      {
        who: ['admin'],
        confirm: 'Restore the earlier settings?',
        fields: [F.text('eventId', 'Event id', { optional: false })],
      },
    ),
  ],
  init(ctx) {
    const changes = () => ctx.audit.read().filter(e => e.type === 'b3.config.changed');
    ctx.route('GET', '/api/v1/b7/ops/config-history', { need: 'admin' }, r => {
      const rows = changes()
        .filter(e => !r.query.automation || e.payload.id === r.query.automation)
        .reverse()
        .slice(0, 200)
        .map(e => ({
          ts: e.ts,
          automation: e.payload.id,
          actor: ctx.kit.userName(e.actorId),
          changed: Object.keys(e.payload.after || {})
            .filter(k => JSON.stringify((e.payload.before || {})[k]) !== JSON.stringify(e.payload.after[k]))
            .join(', '),
          eventId: e.id,
          before: e.payload.before,
          after: e.payload.after,
        }));
      return { rows };
    });
    ctx.route('POST', '/api/v1/b7/ops/config-history/rollback', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { eventId: 'str:3..64' });
      const e = changes().find(x => x.id === b.eventId);
      if (!e) throw new ctx.HttpError(404, 'change_not_found');
      const id = e.payload.id;
      if (!ctx.kit.automations.has(id) && !ctx.db.t('kv').get('b3cfg:' + id))
        throw new ctx.HttpError(409, 'automation_unknown');
      const cfg = ctx.kit.cfg(id, {}).set(e.payload.before || {});
      ctx.log.audit(r, 'b7.config.rollback', { id, eventId: e.id, restored: e.payload.before });
      return { config: cfg, automation: id };
    });
  },
});
