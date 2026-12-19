// B8-054: the lead’s speaking pace in words per minute for each five-minute window, from caption lines.
import { rpt, round } from '../../../lib/b8.js';
export default rpt({
  id: 'talk-pace-analyser',
  code: 'B8-054',
  group: 'live8',
  order: 1312,
  scope: 'session',
  who: ['teaching'],
  path: '/api/v1/sessions/:sid/b8/talk-pace',
  need: { need: 'teaching' },
  name: 'Talk-pace analyser: words per minute of the lead, window by window',
  summary:
    'Caption lines carry a time relative to the class start. Words are counted per 5-minute window and divided by 5. Windows above the fast limit (default 180 wpm) or, when there are at least 10 words, below the slow limit (default 90 wpm) are marked. Captions are typed or recognised text, so pace is an estimate.',
  fields: [
    { name: 'fastWpm', label: 'Fast above (wpm)', type: 'number', default: 180, optional: true },
    { name: 'slowWpm', label: 'Slow below (wpm)', type: 'number', default: 90, optional: true },
  ],
  cols: [
    { key: 'window', label: 'Minutes into class' },
    { key: 'words', label: 'Words' },
    { key: 'wpm', label: 'Words per minute' },
    { key: 'flag', label: 'Pace' },
  ],
  run(ctx, r) {
    const fast = Number(r.query.fastWpm) || 180,
      slow = Number(r.query.slowWpm) || 90;
    const w = new Map();
    for (const l of ctx.db.t('b3_caption_lines').where(l => l.sessionId === r.session.id)) {
      const k = Math.floor((l.tRel || 0) / 300);
      w.set(k, (w.get(k) || 0) + String(l.text).trim().split(/\s+/).filter(Boolean).length);
    }
    const rows = [...w]
      .sort((a, b) => a[0] - b[0])
      .map(([k, words]) => {
        const wpm = round(words / 5, 1);
        return {
          window: `${k * 5}–${k * 5 + 5}`,
          words,
          wpm,
          flag: wpm > fast ? 'too fast' : words >= 10 && wpm < slow ? 'slow' : 'ok',
        };
      });
    return {
      rows,
      summary: `${rows.filter(x => x.flag === 'too fast').length} fast and ${rows.filter(x => x.flag === 'slow').length} slow window(s).`,
    };
  },
});
