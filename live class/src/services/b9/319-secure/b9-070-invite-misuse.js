// B9-070: invites used after expiry, and creators issuing an unusual number of invites in a day.
import { rpt, lp, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'invite-misuse',
  code: 'B9-070',
  group: 'secure9',
  order: 2070,
  who: ['admin'],
  path: '/api/v1/b9/secure/invite-misuse',
  name: 'Invite misuse: expired invites that were used and invite floods',
  summary:
    'Two checks on the invite table: invites whose used time is after their expiry (a gate that did not hold), and any creator who issued more than N invites in a single day (default 20). Both warrant a look at who is bringing people into classes.',
  fields: [{ name: 'perDay', label: 'Invites per day above', type: 'number', default: 20, optional: true }],
  cols: [
    { key: 'kind', label: 'Finding' },
    { key: 'who', label: 'Creator' },
    { key: 'detail', label: 'Detail' },
  ],
  run(ctx, r) {
    const lim = clamp(r.query.perDay, 20, 1, 10000);
    const I = ctx.db.t('invites').all();
    const rows = [];
    for (const i of I)
      if (i.usedAt && i.exp && i.usedAt > i.exp)
        rows.push({
          kind: 'used after expiry',
          who: ctx.kit.userName(i.createdBy),
          detail: `invite ${i.id}, ${Math.round((i.usedAt - i.exp) / 1000)} s late`,
        });
    const d = new Map();
    for (const i of I) {
      const k = i.createdBy + '|' + lp(i.createdAt).key;
      d.set(k, (d.get(k) || 0) + 1);
    }
    for (const [k, n] of d)
      if (n > lim)
        rows.push({
          kind: 'invite flood',
          who: ctx.kit.userName(k.split('|')[0]),
          detail: `${n} invites on ${k.split('|')[1]}`,
        });
    return { rows, summary: `${rows.length} finding(s) in ${I.length} invite(s).` };
  },
});
