// B8-092: a person downloading many recordings in one hour.
import { watched, clamp, lp } from '../../../lib/b8.js';
export default watched({
  id: 'replay-download-anomaly',
  code: 'B8-092',
  group: 'secure8',
  order: 1608,
  alert: 'secure.download_burst',
  path: '/api/v1/b8/secure/download-bursts',
  who: ['admin'],
  need: { need: 'admin' },
  name: 'Replay download anomaly: bulk recording downloads by one account',
  summary:
    'Downloads (not streaming views) are counted per account per Nairobi hour over the last N days (default 7). Hours with at least 5 downloads (adjustable) are listed. Recordings contain people’s faces and voices, so a burst is a prompt to ask why, not a verdict.',
  fields: [
    { name: 'min', label: 'Downloads in an hour', type: 'number', default: 5, optional: true },
    { name: 'days', label: 'Look back (days)', type: 'number', default: 7, optional: true },
  ],
  cols: [
    { key: 'hour', label: 'Hour' },
    { key: 'user', label: 'Account' },
    { key: 'role', label: 'Role' },
    { key: 'downloads', label: 'Downloads' },
  ],
  run(ctx, r) {
    const min = clamp(r.query.min, 5, 1, 1000),
      since = Date.now() - clamp(r.query.days, 7, 1, 90) * 86400000;
    const m = new Map();
    for (const v of ctx.db.t('rec_views').where(v => v.download && v.ts >= since)) {
      const p = lp(v.ts),
        k = v.userId + '|' + p.key + ' ' + String(p.hh).padStart(2, '0') + ':00';
      m.set(k, (m.get(k) || 0) + 1);
    }
    const rows = [...m]
      .filter(([, n]) => n >= min)
      .map(([k, n]) => {
        const [u, h] = k.split('|');
        return { hour: h, user: ctx.kit.userName(u), role: ctx.kit.user(u)?.role || '', downloads: n };
      })
      .sort((a, b) => b.downloads - a.downloads);
    return { rows, summary: `${rows.length} burst(s).` };
  },
});
