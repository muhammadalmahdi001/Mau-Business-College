// B4-062: review list of privileged-access grants that need attention: unreviewed emergencies, long-pending requests and approved grants past expiry.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'access-grant-review',
  code: 'B4-062',
  group: 'governance',
  order: 292,
  who: ['admin', 'auditor'],
  name: 'Privileged-access grant review: unreviewed emergencies, stale requests, expired-but-open grants',
  summary:
    'Flags grants of recording access that are: emergency and not yet reviewed after 24 h, pending approval longer than 24 h, or approved with an expiry already passed (should read as closed). Auditors and admins only; viewing is written to the ledger.',
  actions: [
    get(
      'Review grants',
      '/api/v1/b4/governance/access-review',
      tbl('items', 'who|Requested by', 'klass|Class', 'status|Status', 'issue|Issue', 'ageH|Age (h)'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b4/governance/access-review',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const items = [];
        for (const g of ctx.db.t('access_grants').all()) {
          const ageH = Math.round((Date.now() - g.createdAt) / 360000) / 10;
          let issue = null;
          if (g.status === 'emergency' && g.reviewRequired && !g.reviewed && ageH > 24)
            issue = 'emergency access not reviewed';
          else if (g.status === 'pending' && ageH > 24) issue = 'request pending over 24 h';
          else if (
            ['approved', 'emergency'].includes(g.status) &&
            g.expiresAt &&
            g.expiresAt < Date.now() &&
            !g.closedAt
          )
            issue = 'expired grant still marked open';
          if (!issue) continue;
          const s = ctx.db.t('sessions').get(g.sessionId);
          items.push({
            who: ctx.kit.userName(g.userId),
            klass: s ? ctx.kit.cls(s)?.title : '—',
            status: g.status,
            issue,
            ageH,
          });
        }
        ctx.kit.audit(
          'b4.access_review.viewed',
          { n: items.length },
          { actorId: r.user.id, actorRole: r.user.role },
        );
        return { items: items.sort((a, c) => c.ageH - a.ageH) };
      },
    );
  },
});
