// B4-111: subtitle quality checks on a class's caption lines: line length, number of lines, reading speed and on-screen duration.
import { svc, get, tbl, F } from '../../../lib/b4.js';
export default svc({
  id: 'caption-readability-qc',
  code: 'B4-111',
  group: 'access2',
  order: 380,
  scope: 'session',
  who: ['teaching'],
  name: 'Caption readability QC: length, lines and reading speed against subtitle norms',
  summary:
    'For each caption line: characters per second until the next line (over 20 flagged: too fast to read), a visible time under 1 s or over 7 s, more than 42 characters per row and more than 2 rows when wrapped at 42. Common subtitle-quality limits; the summary gives the share of lines passing.',
  actions: [
    get(
      'Run QC',
      '/api/v1/sessions/:sid/b4/caption-qc',
      tbl('issues', 'at|At (s)', 'text|Caption', 'problem|Problem'),
      { fields: [F.text('lang', 'Language', { default: 'en' })], note: 'summary' },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b4/caption-qc', { need: 'teaching' }, r => {
      const b = ctx.validate(r.query, { lang: 'str:2..8?' });
      const L = ctx.db
        .t('b3_caption_lines')
        .where(x => x.sessionId === r.session.id && x.lang === (b.lang || 'en'))
        .sort((a, c) => a.tRel - c.tRel);
      const issues = [];
      let bad = 0;
      L.forEach((l, i) => {
        const nxt = L[i + 1],
          dur = nxt ? nxt.tRel - l.tRel : null;
        const p = [];
        const len = String(l.text).length;
        if (dur !== null && dur > 0) {
          if (len / dur > 20) p.push(`reading speed ${Math.round(len / dur)} chars/s`);
          if (dur < 1) p.push('on screen under 1 s');
          if (dur > 7 && len < 20) p.push('long gap after a short line');
        }
        const rows = Math.ceil(len / 42);
        if (rows > 2) p.push(`needs ${rows} rows at 42 chars`);
        if (p.length) {
          bad++;
          issues.push({ at: l.tRel, text: String(l.text).slice(0, 90), problem: p.join('; ') });
        }
      });
      return {
        lines: L.length,
        issues: issues.slice(0, 200),
        summary: L.length
          ? `${L.length - bad} of ${L.length} lines pass (${Math.round((100 * (L.length - bad)) / L.length)}%).`
          : 'No caption lines for this language.',
      };
    });
  },
});
