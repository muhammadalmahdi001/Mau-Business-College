// B7-062: the share of student chat in English, Swahili or mixed, so captions and materials can be offered in the language students actually use.
import { svc, get, tbl, F, pct } from '../../../lib/b7.js';
const EN = new Set(
    'the is are was and you your can could would what how why when where this that with for not have has do does did please sir madam thanks thank question yes no ok okay it we they i me my a an of to in on at'.split(
      ' ',
    ),
  ),
  SW = new Set(
    'na ya wa kwa ni si hii hiyo huu hilo sana tafadhali asante mwalimu swali ndiyo hapana sawa kwamba lakini kama nini vipi gani wapi lini sisi wewe yeye mimi sikii nasikia naomba tunaomba pia bado tayari sasa leo kesho jana'.split(
      ' ',
    ),
  );
export const langOf = text => {
  const t =
    String(text || '')
      .toLowerCase()
      .match(/[a-z']+/g) || [];
  let en = 0,
    sw = 0;
  for (const w of t) {
    if (EN.has(w)) en++;
    if (SW.has(w)) sw++;
  }
  if (en + sw < 2) return 'unclear';
  if (en && sw && Math.min(en, sw) / Math.max(en, sw) >= 0.4) return 'mixed';
  return sw > en ? 'swahili' : 'english';
};
export default svc({
  id: 'chat-language-mix',
  code: 'B7-062',
  group: 'analytics7',
  order: 901,
  who: ['trainer', 'admin'],
  name: 'Chat language mix: English, Swahili and mixed share of student messages',
  summary:
    'Each student chat message is scored against short English and Swahili word lists: clearly one language, mixed (the minority list has at least 40% as many hits), or unclear (fewer than two matched words). Shows the share per class for a cohort. Word lists are small by design; Sheng and slang show as unclear.',
  actions: [
    get(
      'By class',
      '/api/v1/b7/analytics/chat-language',
      tbl(
        'rows',
        'title|Class',
        'messages|Messages',
        'englishPct|English %',
        'swahiliPct|Swahili %',
        'mixedPct|Mixed %',
        'unclearPct|Unclear %',
      ),
      { auto: true, fields: [F.cohort({ optional: true })] },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b7/analytics/chat-language',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const rows = [];
        for (const s of ctx.db
          .t('sessions')
          .where(s => ['ended', 'archived', 'live'].includes(s.status) && !s.drill)) {
          const c = ctx.db.t('classes').get(s.classId);
          if (
            !c ||
            (r.query.cohortId && c.cohortId !== r.query.cohortId) ||
            !ctx.kit.canSeeCohort(r.user, c.cohortId)
          )
            continue;
          const msgs = ctx.db
            .t('chat')
            .where(m => m.sessionId === s.id && m.kind === 'msg' && m.role === 'student' && !m.deleted);
          if (msgs.length < 3) continue;
          const n = { english: 0, swahili: 0, mixed: 0, unclear: 0 };
          for (const m of msgs) n[langOf(m.text)]++;
          rows.push({
            title: c.title,
            messages: msgs.length,
            englishPct: pct(n.english, msgs.length, 0),
            swahiliPct: pct(n.swahili, msgs.length, 0),
            mixedPct: pct(n.mixed, msgs.length, 0),
            unclearPct: pct(n.unclear, msgs.length, 0),
          });
        }
        return { rows: rows.slice(-60) };
      },
    );
  },
});
