// B7-064: the free-text reasons students give in disputes and corrections are sorted into causes (illness, transport, network, work, family, other) and counted.
import { svc, get, tbl, F, pct } from '../../../lib/b7.js';
const CATS = [
  [
    'network',
    /network|internet|data bundle|bundles|wifi|wi-fi|connection|signal|power|electricity|blackout|kplc|mtandao/i,
  ],
  ['illness', /sick|ill\b|illness|hospital|clinic|malaria|fever|unwell|doctor|mgonjwa/i],
  ['transport', /transport|matatu|bus\b|traffic|jam|flood|road|fare|usafiri/i],
  ['work', /work|job|shift|duty|attachment|kazi/i],
  ['family', /funeral|burial|family|baby|child|wedding|bereave|msiba|mama|father|mother/i],
  ['device', /phone|laptop|battery|charger|camera|microphone|mic\b|browser|crash|update/i],
];
export const classify = text => {
  for (const [k, re] of CATS) if (re.test(text || '')) return k;
  return 'other';
};
export default svc({
  id: 'excuse-reason-classifier',
  code: 'B7-064',
  group: 'analytics7',
  order: 903,
  who: ['trainer', 'admin'],
  name: 'Excuse-reason classifier: why students say they missed or were marked wrongly, by cause',
  summary:
    'Reads the reason text of attendance disputes and corrections (no names in the output) and sorts each by keyword into network or power, illness, transport, work, family, device or other. Counts per cause per cohort show whether the real problem is connectivity, transport or something the college can fix. Keyword rules, not understanding.',
  actions: [
    get(
      'Reasons by cause',
      '/api/v1/b7/analytics/excuse-reasons',
      tbl('rows', 'cause|Cause', 'n|Requests', 'share|Share %'),
      { auto: true, fields: [F.cohort({ optional: true })] },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b7/analytics/excuse-reasons',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const cnt = {};
        let total = 0;
        const texts = [
          ...ctx.db
            .t('disputes')
            .all()
            .map(d => ({ sid: d.sessionId, t: d.reason })),
          ...ctx.db
            .t('att_corrections')
            .all()
            .map(d => ({ sid: d.sessionId, t: d.reason })),
        ];
        for (const x of texts) {
          const c = ctx.db.t('classes').get(ctx.db.t('sessions').get(x.sid)?.classId);
          if (
            !c ||
            (r.query.cohortId && c.cohortId !== r.query.cohortId) ||
            !ctx.kit.canSeeCohort(r.user, c.cohortId)
          )
            continue;
          const k = classify(x.t);
          cnt[k] = (cnt[k] || 0) + 1;
          total++;
        }
        return {
          total,
          rows: Object.entries(cnt)
            .map(([cause, n]) => ({ cause, n, share: pct(n, total, 0) }))
            .sort((a, b) => b.n - a.n),
        };
      },
    );
  },
});
