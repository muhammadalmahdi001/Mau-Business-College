// B5-083: recordings and chat that should already have been removed under their class retention period but are still stored (and are not under a hold).
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'retention-overdue-audit',
  code: 'B5-083',
  group: 'governance2',
  order: 424,
  who: ['admin', 'auditor'],
  name: 'Retention overdue audit: data kept past its retention period',
  summary:
    'Applies the same rule as the disposal job (class over longer than its retention days, no active hold). Anything still present is overdue and listed with how many days late; zero overdue is the healthy result and shows the disposal job is keeping up.',
  actions: [
    get(
      'Audit',
      '/api/v1/b5/governance/retention-overdue',
      tbl('rows', 'title|Class', 'what|Data', 'count|Items', 'daysLate|Days late'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/governance/retention-overdue',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const now = Date.now(),
          rows = [];
        for (const s of ctx.db.t('sessions').where(s => s.status === 'ended')) {
          const k = ctx.kit.cls(s);
          if (!k || ctx.db.t('legal_holds').find(h => h.sessionId === s.id && !h.releasedAt)) continue;
          const limit = (s.actualEnd || s.plannedEnd) + (k.policy?.retentionDays || 365) * 86400000;
          if (now <= limit) continue;
          const late = Math.round((now - limit) / 86400000);
          const recs = ctx.db
            .t('recordings')
            .count(
              x =>
                x.sessionId === s.id && ['complete', 'incomplete', 'failed', 'interrupted'].includes(x.state),
            );
          const chat = ctx.db.t('chat').count(c => c.sessionId === s.id && !c.purged && c.text);
          if (recs) rows.push({ title: k.title, what: 'recordings', count: recs, daysLate: late });
          if (chat) rows.push({ title: k.title, what: 'chat messages', count: chat, daysLate: late });
        }
        return {
          rows: rows.sort((a, b) => b.daysLate - a.daysLate),
          overdueItems: rows.reduce((a, x) => a + x.count, 0),
        };
      },
    );
  },
});
