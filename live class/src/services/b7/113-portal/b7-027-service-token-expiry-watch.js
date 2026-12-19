// B7-027: machine tokens close to expiry, long unused, or about to lapse unnoticed are reported before an integration silently stops.
import { autoSvc, DAY_MS } from '../../../lib/b7.js';
export default autoSvc({
  id: 'service-token-expiry-watch',
  code: 'B7-027',
  group: 'portal7',
  order: 834,
  name: 'Service-token expiry watch: integration tokens that expire soon or never get used',
  who: ['admin'],
  summary:
    'Lists every service identity that is not revoked: days left, last use, scopes. Tokens with fewer days left than the warning period raise one alert per token; tokens never used after a week are flagged as likely misconfigured integrations.',
  def: { warnDays: 3, unusedDays: 7 },
  labels: { warnDays: 'Warn when days left under', unusedDays: 'Unused for days' },
  ranges: { warnDays: '1..30', unusedDays: '1..90' },
  everyMs: 3600000,
  rows: 'tokens',
  cols: [
    { key: 'name', label: 'Name' },
    { key: 'scopes', label: 'Scopes' },
    { key: 'daysLeft', label: 'Days left' },
    { key: 'lastUsed', label: 'Last used', fmt: 'time' },
    { key: 'flag', label: 'Flag' },
  ],
  run(ctx, cfg) {
    const rows = list(ctx, cfg);
    for (const x of rows.filter(r => r.flag.startsWith('expires')))
      ctx.kit.alert({
        kind: 'integration.token_expiring',
        severity: 'warning',
        key: 'svctok:' + x.id,
        text: `Service token “${x.name}” ${x.flag} (${x.daysLeft} day(s) left).`,
        audience: 'admins',
        ttlMs: DAY_MS,
      });
    return { tokens: rows.length, flagged: rows.filter(r => r.flag).length };
  },
  extra: (ctx, cfg) => ({ tokens: list(ctx, cfg) }),
});
function list(ctx, cfg) {
  const now = Date.now();
  return ctx.db
    .t('b6_service_ids')
    .where(t => !t.revoked)
    .map(t => {
      const daysLeft = Math.floor((t.expires - now) / DAY_MS);
      let flag = '';
      if (daysLeft < 0) flag = 'expired';
      else if (daysLeft < cfg.warnDays) flag = 'expires soon';
      else if (!t.lastUsed && now - t.createdAt > cfg.unusedDays * DAY_MS) flag = 'never used';
      return {
        id: t.id,
        name: t.name,
        scopes: (t.scopes || []).join(', '),
        daysLeft,
        lastUsed: t.lastUsed,
        flag,
      };
    })
    .sort((a, b) => a.daysLeft - b.daysLeft);
}
