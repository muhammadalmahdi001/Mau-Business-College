// B3-076: what did the class talk about? Top terms in public chat ranked by TF-IDF (messages as documents) with simple bigrams; lexical statistics, not language understanding.
import { text } from '../../../core/kit.js';
export default {
  id: 'chat-topic-extractor',
  order: 144,
  group: 'engagement',
  codes: { 'B3-076': ['B', 'Chat topic extractor: TF-IDF terms and bigrams from public chat'] },
  ui: {
    scope: 'session',
    who: ['staff'],
    title: 'Chat topics',
    summary:
      'Stop-words removed; weight = term frequency × inverse document frequency across the messages. Private and deleted messages are never read.',
    actions: [
      {
        id: 'run',
        label: 'Top terms',
        method: 'GET',
        path: '/api/v1/sessions/:sid/chat/topics',
        fields: [],
        auto: true,
        render: { type: 'bars', rows: 'terms', label: 'term', value: 'weight' },
        note: 'text',
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/chat/topics', { need: 'staff' }, r => {
      const msgs = ctx.db
        .t('chat')
        .where(c => c.sessionId === r.session.id && !c.deleted && !['private', 'announce'].includes(c.kind))
        .map(c => text.tokens(c.text));
      if (msgs.length < 3) return { terms: [], text: 'Fewer than 3 public messages: nothing to summarise.' };
      const df = new Map(),
        tf = new Map();
      for (const toks of msgs) {
        const set = new Set(toks);
        for (const t of set) df.set(t, (df.get(t) || 0) + 1);
        const grams = new Set();
        for (let i = 0; i < toks.length - 1; i++) grams.add(toks[i] + ' ' + toks[i + 1]);
        for (const g of grams) df.set(g, (df.get(g) || 0) + 1);
        for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
        for (const g of grams) tf.set(g, (tf.get(g) || 0) + 1);
      }
      const N = msgs.length;
      const terms = [...tf]
        .filter(([t]) => df.get(t) >= 2)
        .map(([t, f]) => ({
          term: t,
          weight: Math.round(f * Math.log(1 + N / df.get(t)) * 100) / 100,
          messages: df.get(t),
        }))
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 15);
      return { terms, text: `${N} public messages analysed.` };
    });
  },
};
