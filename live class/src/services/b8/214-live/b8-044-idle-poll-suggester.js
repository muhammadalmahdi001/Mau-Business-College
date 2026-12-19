// B8-044: a live class with no student interaction for several minutes gets a ready-made poll drafted from the question bank.
import { watched, b8t, clamp } from '../../../lib/b8.js';
export default watched({
  id: 'idle-poll-suggester',
  code: 'B8-044',
  group: 'live8',
  order: 1302,
  alert: 'live.idle_class',
  path: '/api/v1/b8/live/idle-polls',
  name: 'Idle-class poll suggester: draft a bank question as a poll when nobody has interacted',
  summary:
    'Interaction = student chat message, poll answer or question. When a live class has none for the idle time (default 8 minutes) and has been live at least that long, the best-discriminating unused question of the cohort’s bank becomes a draft suggestion for the lead (one per class per 30 minutes). The lead publishes it from the poll panel.',
  fields: [{ name: 'idleMin', label: 'Idle minutes', type: 'number', default: 8, optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'idleMin', label: 'Idle (min)' },
    { key: 'suggestion', label: 'Suggested question' },
  ],
  run(ctx, r) {
    const idle = clamp(r.query.idleMin, 8, 1, 120) * 60000,
      now = Date.now();
    const S = b8t(ctx)('poll_suggestions');
    const rows = [];
    for (const s of ctx.db
      .t('sessions')
      .where(s => s.status === 'live' && s.actualStart && now - s.actualStart >= idle)) {
      if (!ctx.kit.mineOrAdmin(r, s)) continue;
      const since = now - idle;
      const act =
        ctx.db
          .t('chat')
          .count(
            c =>
              c.sessionId === s.id && c.role === 'student' && c.kind === 'msg' && !c.deleted && c.ts >= since,
          ) +
        ctx.db.t('poll_responses').count(p => p.sessionId === s.id && (p.createdAt || 0) >= since) +
        ctx.db.t('questions').count(q => q.sessionId === s.id && q.createdAt >= since);
      if (act) continue;
      const c = ctx.kit.cls(s);
      const used = new Set([
        ...ctx.db
          .t('polls')
          .where(p => p.sessionId === s.id)
          .map(p => p.title),
        ...S.where(x => x.sessionId === s.id).map(x => x.text),
      ]);
      const item = (ctx.b7?.bank?.({ cohortId: c.cohortId }) || []).find(
        b => !used.has(b.text) && b.options?.length >= 2,
      );
      if (!item) continue;
      const last = S.where(x => x.sessionId === s.id).sort((a, b) => b.createdAt - a.createdAt)[0];
      if (last && now - last.createdAt < 30 * 60000) continue;
      if (r.system) {
        S.insert({ sessionId: s.id, text: item.text, options: item.options, correct: item.correct });
        ctx.kit.alert({
          kind: 'live.idle_class',
          sessionId: s.id,
          key: 'b8idle:' + s.id,
          severity: 'info',
          ttlMs: 30 * 60000,
          text: `Quiet for ${Math.round(idle / 60000)} min. Suggested poll: ${item.text}`,
        });
      }
      rows.push({
        title: c.title,
        idleMin: Math.round(idle / 60000),
        suggestion: item.text,
        sessionId: s.id,
      });
    }
    return { rows, summary: `${rows.length} idle class(es) with a suggested poll.` };
  },
});
