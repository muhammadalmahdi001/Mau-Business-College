// B9-039: per class, how many student chat messages are questions; classes where students asked nothing are flagged.
import { rpt, mine, endedOf, round, clamp } from '../../../lib/b9.js';
const isQ = t =>
  /\?\s*$/.test(t) ||
  /^(what|why|how|when|where|who|which|can|could|is|are|do|does|did|will|would|nini|kwa nini|vipi|lini|wapi|nani)\b/i.test(
    t.trim(),
  );
export default rpt({
  id: 'student-question-ratio',
  code: 'B9-039',
  group: 'live9',
  order: 2039,
  path: '/api/v1/b9/live/question-ratio',
  name: 'Student question ratio: how much of the chat is students asking questions',
  summary:
    'A message counts as a question when it ends with a question mark or starts with a question word in English or Swahili. Per ended class the number of student messages, the number of questions and the ratio are shown; classes with 10+ student messages and no question are flagged as passive.',
  fields: [{ name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 45, optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'studentMessages', label: 'Student messages' },
    { key: 'questions', label: 'Questions' },
    { key: 'ratioPct', label: 'Questions (%)' },
    { key: 'flag', label: 'Flag' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.sinceDays, 45, 1, 365) * 86400000;
    const rows = [];
    for (const s of endedOf(ctx, { since })) {
      if (!mine(ctx, r, s)) continue;
      const m = ctx.db
        .t('chat')
        .where(c => c.sessionId === s.id && c.role === 'student' && c.kind === 'msg' && !c.deleted);
      if (!m.length) continue;
      const q = m.filter(c => isQ(String(c.text || ''))).length;
      rows.push({
        title: ctx.kit.cls(s).title,
        studentMessages: m.length,
        questions: q,
        ratioPct: round((100 * q) / m.length, 1),
        flag: !q && m.length >= 10 ? 'passive' : '',
      });
    }
    return { rows, summary: `${rows.length} class(es); ${rows.filter(x => x.flag).length} passive.` };
  },
});
