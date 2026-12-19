// B4-089: Flesch reading ease and sentence length of the announcements posted in a class.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'announcement-readability',
  code: 'B4-089',
  group: 'comms2',
  order: 334,
  scope: 'session',
  who: ['staff'],
  st: 'P',
  limit:
    'Flesch formula and syllable counting are tuned for English; Swahili or mixed-language notices give unreliable scores',
  name: 'Announcement readability: Flesch reading ease and long-sentence check',
  summary:
    'For each announcement posted in the class: Flesch reading ease = 206.835 − 1.015 × (words ÷ sentences) − 84.6 × (syllables ÷ words), with syllables counted by vowel groups. Below 50 is flagged hard, as is any sentence over 25 words. Meant to keep notices short and clear for learners reading in a second language.',
  actions: [
    get(
      'Check announcements',
      '/api/v1/sessions/:sid/b4/readability',
      tbl(
        'items',
        'text|Announcement',
        'words|Words',
        'ease|Reading ease',
        'longSentences|Sentences >25 words',
        'verdict|Verdict',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const { stats, text } = ctx.kit;
    const syl = w => {
      const m = w
        .toLowerCase()
        .replace(/e$/, '')
        .match(/[aeiouy]+/g);
      return Math.max(1, m ? m.length : 1);
    };
    ctx.route('GET', '/api/v1/sessions/:sid/b4/readability', { need: 'staff' }, r => ({
      items: ctx.db
        .t('chat')
        .where(c => c.sessionId === r.session.id && c.kind === 'announce' && !c.deleted)
        .map(c => {
          const sents = text.sentences(c.text);
          const words = String(c.text).match(/[A-Za-z']+/g) || [];
          if (!sents.length || !words.length) return null;
          const s = words.reduce((a, w) => a + syl(w), 0);
          const ease = 206.835 - 1.015 * (words.length / sents.length) - 84.6 * (s / words.length);
          const long = sents.filter(x => (x.match(/[A-Za-z']+/g) || []).length > 25).length;
          return {
            text: String(c.text).slice(0, 100),
            words: words.length,
            ease: stats.round(ease, 0),
            longSentences: long,
            verdict: ease < 50 || long ? 'hard to read: shorten' : 'clear',
          };
        })
        .filter(Boolean),
    }));
  },
});
