// B8-059: chooses English or Swahili for a person (stored choice, else the language of their recent chat) and renders catalogue strings in it.
import { multi, sget, act, round } from '../../../lib/b8.js';
const SW = new Set(
  'na ya wa kwa ni sana asante habari tafadhali sijaelewa naomba mwalimu darasa swali tunaomba hapana ndiyo sawa pole karibu leo kesho jana shule mimi wewe hii hiyo nini lini wapi vipi gani bado tena sasa kwamba lakini kama pia hapa kila yote ninaomba tupo yupo hamna mambo vizuri'.split(
    ' ',
  ),
);
const EN = new Set(
  'the is are was what why how when can could please thanks thank you this that and for with not have do does did my your it'.split(
    ' ',
  ),
);
export const detect = texts => {
  let sw = 0,
    en = 0;
  for (const t of texts)
    for (const w of String(t)
      .toLowerCase()
      .match(/[a-z']+/g) || []) {
      if (SW.has(w)) sw++;
      if (EN.has(w)) en++;
    }
  const n = sw + en;
  return { lang: sw > en ? 'sw' : 'en', confidence: n ? round(Math.abs(sw - en) / n, 2) : 0, sw, en };
};
export default multi({
  id: 'language-router',
  code: 'B8-059',
  group: 'comms8',
  order: 1403,
  who: ['student', 'trainer', 'admin'],
  name: 'Language router: Swahili or English for each person, and strings rendered in it',
  summary:
    'A language the person chose in settings always wins. Otherwise the last 30 chat messages are scored by common Swahili versus English words; the larger count decides and the confidence is the margin. With fewer than 5 recognised words the answer is English with confidence 0. The render action returns a catalogue string in the chosen language.',
  actions: [
    sget('Which language', '/api/v1/b8/comms/language', { type: 'kv', path: 'result' }, { auto: true }),
    act(
      'render',
      'Render a string',
      'POST',
      '/api/v1/b8/comms/language/render',
      { type: 'kv', path: 'result' },
      { fields: [{ name: 'key', label: 'Catalogue key', type: 'text', default: 'class.starting_soon' }] },
    ),
  ],
  routes(ctx) {
    const pick = (r, id) => {
      const set = ctx.db.t('kv').get('b3lang:' + id)?.v;
      if (set) return { lang: set, source: 'chosen', confidence: 1 };
      const d = detect(
        ctx.db
          .t('chat')
          .where(c => c.userId === id && c.kind === 'msg' && !c.deleted)
          .sort((a, b) => b.ts - a.ts)
          .slice(0, 30)
          .map(c => c.text),
      );
      if (d.sw + d.en < 5) return { lang: 'en', source: 'default', confidence: 0 };
      return { lang: d.lang, source: 'chat', confidence: d.confidence };
    };
    const who = r => {
      const id =
        (['trainer', 'admin'].includes(r.user.role) && (r.query?.userId || r.body?.userId)) || r.user.id;
      if (!ctx.kit.user(id)) throw new ctx.HttpError(404, 'user_not_found');
      return id;
    };
    ctx.route('GET', '/api/v1/b8/comms/language', { need: 'any' }, r => ({ result: pick(r, who(r)) }));
    ctx.route('POST', '/api/v1/b8/comms/language/render', { need: 'any' }, r => {
      const k = String(r.body?.key || '');
      if (!k || k.length > 80) throw new ctx.HttpError(400, 'key_required');
      const p = pick(r, who(r));
      return { result: { ...p, key: k, text: ctx.b3.i18n.t(k, p.lang) } };
    });
  },
});
