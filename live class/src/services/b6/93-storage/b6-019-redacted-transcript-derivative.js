// B6-019: creates a redacted copy of a transcript and records where it came from: source hash, rules, who, why, and a link to the previous derivative.
import { svc, act, kv, F, sha, tbl, get } from '../../../lib/b6.js';
const PAT = { email: /[\w.+-]+@[\w-]+\.[\w.-]+/g, phone: /(?:\+?\d[\d\s-]{8,}\d)/g, number: /\b\d{6,}\b/g };
export const redactText = (t, phrases, kinds) => {
  let n = 0;
  let s = String(t);
  for (const p of phrases) {
    if (!p) continue;
    const re = new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    s = s.replace(re, () => {
      n++;
      return '█'.repeat(Math.min(p.length, 12));
    });
  }
  for (const k of kinds)
    if (PAT[k])
      s = s.replace(PAT[k], m => {
        n++;
        return '█'.repeat(Math.min(m.length, 12));
      });
  return { text: s, n };
};
export default svc({
  id: 'redacted-transcript-derivative',
  code: 'B6-019',
  group: 'storage6',
  order: 618,
  who: ['trainer', 'admin'],
  name: 'Redacted transcript derivative with recorded provenance',
  closes: {
    'LC-267': ['P', 'Transcripts can be redacted into a derivative; video cannot be edited'],
    'LC-268': ['P', 'Provenance chain (source hash, rules, actor, reason) kept for transcript derivatives'],
  },
  st: 'P',
  limit:
    'Redaction works on transcript text only. Cutting or blurring the video itself needs a media editor that this build does not contain; the original recording is never changed.',
  summary:
    'Phrases and patterns (email, phone, long numbers) are replaced with blocks. The derivative stores the SHA-256 of the source cues, the rules, the actor, the reason and the previous derivative’s hash, so the chain can be checked by B6-020. The original stays untouched.',
  actions: [
    act('make', 'Create redacted transcript', 'POST', '/api/v1/b6/derivatives/transcript', kv(), {
      fields: [
        F.text('recordingId', 'Recording id', { optional: false }),
        F.text('lang', 'Language', { default: 'en' }),
        F.text('phrases', 'Phrases to remove (comma separated)'),
        F.text('patterns', 'Patterns: email, phone, number (comma separated)'),
        F.text('reason', 'Reason (at least 10 characters)', { optional: false }),
      ],
    }),
    get(
      'Derivatives of a recording',
      '/api/v1/b6/derivatives',
      tbl(
        'rows',
        'id|Id',
        'lang|Language',
        'redactions|Redactions',
        'by|By',
        'at|Created|time',
        'derivedHash|Hash',
      ),
      { fields: [F.text('recordingId', 'Recording id', { optional: false })] },
    ),
  ],
  init(ctx) {
    const D = () => ctx.db.t('b6_derivatives');
    const staffOf = (u, sid) => u.role === 'admin' || ctx.kit.isStaffRel(ctx.kit.relationOf(u, sid));
    const cuesHash = c => sha(JSON.stringify(c));
    ctx.b6deriv = { cuesHash };
    ctx.route(
      'POST',
      '/api/v1/b6/derivatives/transcript',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.body, {
          recordingId: 'str:1..64',
          lang: 'str:2..10?',
          phrases: 'str:0..500?',
          patterns: 'str:0..60?',
          reason: 'str:10..300',
        });
        const rec = ctx.db.t('recordings').get(b.recordingId);
        if (!rec) throw new ctx.HttpError(404, 'recording_not_found');
        if (!staffOf(r.user, rec.sessionId)) throw new ctx.HttpError(403, 'staff_only');
        const lang = b.lang || 'en';
        const cap = ctx.db
          .t('captions')
          .find(c => c.recordingId === rec.id && c.lang === lang && !c.disposed);
        if (!cap || !cap.cues?.length) throw new ctx.HttpError(404, 'no_transcript');
        const phrases = (b.phrases || '')
          .split(',')
          .map(x => x.trim())
          .filter(Boolean);
        const kinds = (b.patterns || '')
          .split(',')
          .map(x => x.trim())
          .filter(Boolean);
        if (!phrases.length && !kinds.length) throw new ctx.HttpError(400, 'no_redaction_rules');
        let total = 0;
        const cues = cap.cues.map(c => {
          const x = redactText(c.text ?? '', phrases, kinds);
          total += x.n;
          return { ...c, text: x.text };
        });
        const prev = D()
          .where(d => d.sourceId === cap.id)
          .sort((a, c) => c.at - a.at)[0];
        const row = {
          kind: 'transcript',
          recordingId: rec.id,
          sessionId: rec.sessionId,
          sourceId: cap.id,
          lang,
          sourceHash: cuesHash(cap.cues),
          rules: { phrases, kinds },
          redactions: total,
          reason: b.reason,
          by: r.user.id,
          at: Date.now(),
          prevHash: prev?.derivedHash || null,
          cues,
        };
        row.derivedHash = sha(JSON.stringify({ s: row.sourceHash, c: cues, p: row.prevHash, r: row.rules }));
        const d = D().insert(row);
        ctx.log.audit(
          r,
          'b6.derivative.created',
          { sourceHash: row.sourceHash, derivedHash: row.derivedHash, redactions: total, reason: b.reason },
          rec.id,
        );
        return { id: d.id, redactions: total, sourceHash: row.sourceHash, derivedHash: row.derivedHash };
      },
    );
    ctx.route('GET', '/api/v1/b6/derivatives', { need: 'any' }, r => {
      const b = ctx.validate(r.query, { recordingId: 'str:1..64' });
      const rec = ctx.db.t('recordings').get(b.recordingId);
      if (!rec) throw new ctx.HttpError(404, 'recording_not_found');
      if (!staffOf(r.user, rec.sessionId)) throw new ctx.HttpError(403, 'staff_only');
      return {
        rows: D()
          .where(d => d.recordingId === rec.id)
          .map(d => ({
            id: d.id,
            lang: d.lang,
            redactions: d.redactions,
            by: ctx.kit.userName(d.by),
            at: d.at,
            derivedHash: d.derivedHash.slice(0, 16),
          })),
      };
    });
    ctx.route('GET', '/api/v1/b6/derivatives/:id', { need: 'any' }, r => {
      const d = D().get(r.params.id);
      if (!d) throw new ctx.HttpError(404, 'derivative_not_found');
      if (!staffOf(r.user, d.sessionId)) throw new ctx.HttpError(403, 'staff_only');
      return { derivative: d };
    });
  },
});
