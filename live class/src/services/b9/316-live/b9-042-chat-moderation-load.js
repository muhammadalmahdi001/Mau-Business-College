// B9-042: deleted and pinned messages per class; a high delete share means moderation is eating the lesson.
import { rpt, mine, endedOf, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'chat-moderation-load',
  code: 'B9-042',
  group: 'live9',
  order: 2042,
  path: '/api/v1/b9/live/moderation-load',
  name: 'Chat moderation load: deleted and pinned messages per class',
  summary:
    'Counts messages, deleted messages and pinned messages per class. Classes above the delete threshold (default 10% with at least 3 deletions) are marked, so repeated trouble in one cohort can be handled with a conversation instead of one message at a time.',
  fields: [
    { name: 'deletePct', label: 'Mark above (% deleted)', type: 'number', default: 10, optional: true },
    { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 60, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'messages', label: 'Messages' },
    { key: 'deleted', label: 'Deleted' },
    { key: 'deletedPct', label: 'Deleted (%)' },
    { key: 'pinned', label: 'Pinned' },
  ],
  run(ctx, r) {
    const th = clamp(r.query.deletePct, 10, 1, 100),
      since = Date.now() - clamp(r.query.sinceDays, 60, 1, 365) * 86400000;
    const rows = [];
    for (const s of endedOf(ctx, { since })) {
      if (!mine(ctx, r, s)) continue;
      const m = ctx.db.t('chat').where(c => c.sessionId === s.id && c.kind === 'msg');
      if (!m.length) continue;
      const del = m.filter(c => c.deleted).length,
        pin = m.filter(c => c.pinned).length,
        p = (100 * del) / m.length;
      if (del >= 3 && p >= th)
        rows.push({
          title: ctx.kit.cls(s).title,
          messages: m.length,
          deleted: del,
          deletedPct: round(p, 1),
          pinned: pin,
        });
    }
    rows.sort((a, b) => b.deletedPct - a.deletedPct);
    return { rows, summary: `${rows.length} class(es) above ${th}% deleted.` };
  },
});
