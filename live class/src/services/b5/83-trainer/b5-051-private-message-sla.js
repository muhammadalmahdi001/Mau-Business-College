// B5-051: private student messages to staff that nobody has replied to yet, oldest first, so none are forgotten.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'private-message-sla',
  code: 'B5-051',
  group: 'trainer',
  order: 363,
  who: ['trainer', 'admin'],
  name: 'Private-message SLA: student messages still waiting for a staff reply',
  summary:
    'In the last 7 days of your classes: a private message from a student to staff counts as answered when any staff member sends that student a private message afterwards. Unanswered ones older than the limit (default 15 minutes) are listed oldest first.',
  actions: [
    get(
      'Waiting',
      '/api/v1/b5/trainer/private-sla',
      tbl('rows', 'title|Class', 'name|Student', 'text|Message', 'ageMin|Waiting (min)'),
      { fields: [F.num('limit', 'Limit (min)', 15)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/trainer/private-sla', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const limit = Math.max(1, Number(r.query.limit) || 15),
        now = Date.now();
      const rows = [];
      for (const s of ctx.kit.sessionsWhere(
        s =>
          s.plannedStart > now - 7 * 86400000 &&
          (r.user.role === 'admin' || ctx.kit.staffIdsOf(s).includes(r.user.id)),
      )) {
        const ch = ctx.db
          .t('chat')
          .where(c => c.sessionId === s.id && c.to && !c.deleted && c.kind === 'msg')
          .sort((a, b) => a.ts - b.ts);
        for (const m of ch) {
          if (m.role !== 'student') continue;
          const replied = ch.some(x => x.role !== 'student' && x.to === m.userId && x.ts > m.ts);
          const age = Math.round((now - m.ts) / 60000);
          if (!replied && age >= limit)
            rows.push({
              title: ctx.kit.cls(s).title,
              name: m.name,
              text: String(m.text).slice(0, 80),
              ageMin: age,
            });
        }
      }
      return { limit, rows: rows.sort((a, b) => b.ageMin - a.ageMin) };
    });
  },
});
