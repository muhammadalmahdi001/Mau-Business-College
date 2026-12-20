// B8-067: scores an announcement draft for readability (sentence length, long words, length) before it is sent.
import { multi, act, round } from '../../../lib/b8.js';
export const grade = text => {
  const sents = String(text)
    .split(/[.!?]+\s|\n+/)
    .map(s => s.trim())
    .filter(Boolean);
  const words = String(text).match(/[A-Za-z']+/g) || [];
  const long = words.filter(w => w.length >= 9).length;
  const avg = sents.length ? words.length / sents.length : 0;
  const notes = [];
  if (avg > 20) notes.push(`average sentence is ${round(avg, 1)} words; aim for 20 or fewer`);
  if (words.length && long / words.length > 0.15)
    notes.push(`${round((100 * long) / words.length, 0)}% of words are long (9+ letters)`);
  if (words.length > 120) notes.push('over 120 words; shorten it');
  if (/\b(ASAP|FYI|kindly|herewith)\b/i.test(text)) notes.push('avoid ASAP / FYI / kindly / herewith');
  if (!words.length) notes.push('no words');
  const score = Math.max(
    0,
    Math.min(
      100,
      round(
        100 -
          Math.max(0, avg - 12) * 3 -
          (words.length ? (100 * long) / words.length : 0) -
          Math.max(0, words.length - 80) * 0.3,
        0,
      ),
    ),
  );
  return { score, words: words.length, sentences: sents.length, avgSentence: round(avg, 1), notes };
};
export default multi({
  id: 'plain-language-checker',
  code: 'B8-067',
  group: 'comms8',
  order: 1411,
  name: 'Plain-language checker: is this announcement easy to read?',
  summary:
    'Score 100 minus 3 per word of average sentence length above 12, minus the percentage of long words (9+ letters), minus 0.3 per word beyond 80. Notes name the specific problems. Text up to 2000 characters; nothing is stored.',
  actions: [
    act(
      'check',
      'Check wording',
      'POST',
      '/api/v1/b8/comms/plain-language',
      { type: 'kv', path: 'result' },
      { fields: [{ name: 'text', label: 'Draft', type: 'text' }] },
    ),
  ],
  routes(ctx) {
    ctx.route('POST', '/api/v1/b8/comms/plain-language', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const t = String(r.body?.text || '');
      if (!t.trim() || t.length > 2000) throw new ctx.HttpError(400, 'text_1_to_2000_chars');
      return { result: grade(t) };
    });
  },
});
