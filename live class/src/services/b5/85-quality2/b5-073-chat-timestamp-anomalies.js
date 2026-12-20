// B5-073: chat messages stamped long before their class existed or long after it ended.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'chat-timestamp-anomalies',
  code: 'B5-073',
  group: 'quality2',
  order: 404,
  who: ['admin'],
  name: 'Chat timestamp anomalies: messages outside the class time window',
  summary:
    'A message is an anomaly when its time is more than 10 minutes before the class record was created or more than 60 minutes after the actual end. Often a skewed device clock or a replayed request; matters because chat is part of the evidence record.',
  actions: [
    get(
      'Scan',
      '/api/v1/b5/quality/chat-timestamps',
      tbl('rows', 'title|Class', 'name|Sender', 'kind|Problem', 'offMin|Minutes off'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/quality/chat-timestamps', { need: 'admin' }, r => {
      const rows = [];
      const S = new Map(
        ctx.db
          .t('sessions')
          .all()
          .map(s => [s.id, s]),
      );
      for (const c of ctx.db.t('chat').where(c => c.ts)) {
        const s = S.get(c.sessionId);
        if (!s) continue;
        const pre = (s.createdAt || 0) - 600000;
        if (c.ts < pre)
          rows.push({
            title: ctx.kit.cls(s)?.title,
            name: c.name,
            kind: 'before class existed',
            offMin: Math.round((pre - c.ts) / 60000),
          });
        if (s.actualEnd && c.ts > s.actualEnd + 3600000)
          rows.push({
            title: ctx.kit.cls(s)?.title,
            name: c.name,
            kind: 'long after end',
            offMin: Math.round((c.ts - s.actualEnd) / 60000),
          });
      }
      const top = k =>
        rows
          .filter(x => x.kind === k)
          .sort((a, b) => b.offMin - a.offMin)
          .slice(0, 100);
      return { rows: [...top('before class existed'), ...top('long after end')], count: rows.length };
    });
  },
});
