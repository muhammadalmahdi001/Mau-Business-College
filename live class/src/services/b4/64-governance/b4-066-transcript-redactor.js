// B4-066: produces a redacted copy of a class's caption transcript (phone numbers, e-mails, ID-like numbers, cards masked) for sharing.
import { svc, get, F } from '../../../lib/b4.js';
export default svc({
  id: 'transcript-redactor',
  code: 'B4-066',
  group: 'governance',
  order: 296,
  scope: 'session',
  who: ['teaching'],
  st: 'P',
  limit:
    'pattern-based (same patterns as B3-091): spelled-out numbers and names are not caught, so a human must still read it before wide sharing',
  name: 'Transcript redactor: masked caption transcript with a count per PII type',
  summary:
    'Joins the live caption lines of the class in time order and masks matches of the PII patterns (Kenyan phone numbers, e-mail addresses, 8-digit ID-like numbers, Luhn-valid cards). Returns the redacted text and how many items of each type were masked. Each export is written to the ledger.',
  actions: [
    get(
      'Redact transcript',
      '/api/v1/sessions/:sid/b4/transcript-redacted',
      { type: 'text', path: 'text', note: 'summary' },
      { fields: [F.text('lang', 'Language code', { default: 'en' })] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b4/transcript-redacted', { need: 'teaching' }, r => {
      const b = ctx.validate(r.query, { lang: 'str:2..8?' });
      const P = ctx.b3?.pii;
      ctx.kit.need(!!P, 503, 'pii_engine_unavailable');
      const lines = ctx.db
        .t('b3_caption_lines')
        .where(x => x.sessionId === r.session.id && x.lang === (b.lang || 'en'))
        .sort((a, c) => a.tRel - c.tRel);
      let text = lines.map(l => l.text).join('\n');
      const counts = {};
      for (const f of P.findPii(text)) {
        counts[f.kind] = (counts[f.kind] || 0) + 1;
        text = text.split(f.raw).join('[' + f.kind + ' removed]');
      }
      ctx.kit.audit(
        'b4.transcript.redacted',
        { lines: lines.length, counts },
        { sessionId: r.session.id, actorId: r.user.id, actorRole: r.access.relation },
      );
      return {
        text,
        lines: lines.length,
        counts,
        summary: lines.length
          ? `${lines.length} caption lines; masked: ${
              Object.entries(counts)
                .map(([k, v]) => `${k} ${v}`)
                .join(', ') || 'nothing found'
            }.`
          : 'No caption lines for this language.',
      };
    });
  },
});
