// B4-112: finds long stretches of a class with no caption line and reports the captioned share of the class.
import { svc, get, tbl, F } from '../../../lib/b4.js';
export default svc({
  id: 'caption-gap-detector',
  code: 'B4-112',
  group: 'access2',
  order: 381,
  scope: 'session',
  who: ['teaching'],
  st: 'P',
  limit:
    'a gap can be genuine silence or a break; the tool cannot tell speech from silence, so it only shows where captions are missing',
  name: 'Caption gap detector: uncaptioned stretches and coverage',
  summary:
    'Sorts caption lines by time since class start; each line is treated as covering up to 6 seconds. Gaps longer than the threshold between coverage ends and the next line (and from the last line to the class end) are listed, together with the captioned share of the class duration.',
  actions: [
    get(
      'Find gaps',
      '/api/v1/sessions/:sid/b4/caption-gaps',
      tbl('gaps', 'fromS|From (s)', 'toS|To (s)', 'lengthS|Length (s)'),
      {
        fields: [F.text('lang', 'Language', { default: 'en' }), F.num('minGapS', 'Report gaps over (s)', 30)],
        note: 'summary',
      },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b4/caption-gaps', { need: 'teaching' }, r => {
      const b = ctx.validate(r.query, { lang: 'str:2..8?', minGapS: 'int:5..600?' });
      const min = b.minGapS || 30;
      const s = r.session;
      const total = Math.max(
        1,
        Math.round(((s.actualEnd || Date.now()) - (s.actualStart || s.plannedStart)) / 1000),
      );
      const L = ctx.db
        .t('b3_caption_lines')
        .where(x => x.sessionId === s.id && x.lang === (b.lang || 'en'))
        .sort((a, c) => a.tRel - c.tRel);
      const gaps = [];
      let covered = 0,
        edge = 0;
      for (const l of L) {
        if (l.tRel - edge > min)
          gaps.push({ fromS: Math.round(edge), toS: Math.round(l.tRel), lengthS: Math.round(l.tRel - edge) });
        const end = l.tRel + 6;
        covered += end - Math.max(l.tRel, edge);
        edge = Math.max(edge, end);
      }
      if (total - edge > min && L.length)
        gaps.push({ fromS: Math.round(edge), toS: total, lengthS: Math.round(total - edge) });
      return {
        lines: L.length,
        gaps: gaps.slice(0, 200),
        coveragePct: Math.round((1000 * Math.min(covered, total)) / total) / 10,
        summary: L.length
          ? `Captions cover about ${Math.round((100 * Math.min(covered, total)) / total)}% of the ${Math.round(total / 60)}-minute class; ${gaps.length} gap(s) over ${min}s.`
          : 'No caption lines for this language.',
      };
    });
  },
});
