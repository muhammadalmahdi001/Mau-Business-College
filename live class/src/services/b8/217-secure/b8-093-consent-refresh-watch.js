// B8-093: students whose latest recording-notice acknowledgement is for an older notice version than the current one.
import { watched } from '../../../lib/b8.js';
export default watched({
  id: 'consent-refresh-watch',
  code: 'B8-093',
  group: 'secure8',
  order: 1609,
  alert: 'secure.consent_refresh',
  path: '/api/v1/b8/secure/consent-refresh',
  who: ['admin'],
  need: { need: 'admin' },
  name: 'Consent refresh watch: acknowledgements given under an outdated notice',
  summary:
    'For every student who acknowledged a recording notice in the last 180 days, the newest acknowledgement’s notice version is compared with the platform’s current policy version. Students on an older version are listed with the number of recorded classes since then, so the notice can be re-shown at the next join. Students who never acknowledged are the consent-gap report’s job and are not repeated here.',
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'version', label: 'Acknowledged version' },
    { key: 'current', label: 'Current' },
    { key: 'at', label: 'Acknowledged', fmt: 'time' },
  ],
  run(ctx) {
    const cur = ctx.cfg.policyVersion,
      since = Date.now() - 180 * 86400000;
    const last = new Map();
    for (const c of ctx.db.t('consents').where(c => c.kind === 'acknowledgement' && c.ts >= since)) {
      const p = last.get(c.userId);
      if (!p || c.ts > p.ts) last.set(c.userId, c);
    }
    const rows = [...last.values()]
      .filter(c => c.noticeVersion !== cur)
      .map(c => ({ student: ctx.kit.userName(c.userId), version: c.noticeVersion, current: cur, at: c.ts }))
      .sort((a, b) => a.at - b.at);
    return { rows, summary: `${rows.length} student(s) on an outdated notice.` };
  },
});
