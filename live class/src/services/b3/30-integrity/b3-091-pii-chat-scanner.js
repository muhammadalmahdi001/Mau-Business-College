// B3-091: scans class chat for personal data pasted by mistake (phone numbers, e-mail addresses, national-ID-like numbers, payment-card numbers that pass the Luhn check) and alerts staff with a masked sample, never the full value.
import { autoUi } from '../../../core/kit.js';
const DEF = { everySec: 60, scanLive: true, alsoPrivate: false };
export const PATTERNS = [
  ['phone', /(?:\+?254|\b0)[17]\d{8}\b/g],
  ['email', /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi],
  ['id-number', /\b\d{8}\b/g],
  ['card', /\b(?:\d[ -]?){13,19}\b/g],
];
const luhn = s => {
  const d = s.replace(/\D/g, '');
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0,
    alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = +d[i];
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
};
export const mask = s =>
  s.length <= 4 ? '****' : s.slice(0, 2) + '*'.repeat(Math.max(2, s.length - 4)) + s.slice(-2);
export const findPii = text => {
  const out = [];
  const t = String(text || '');
  for (const [kind, re] of PATTERNS)
    for (const m of t.matchAll(re)) {
      if (kind === 'card' && !luhn(m[0])) continue;
      if (kind === 'id-number' && out.some(o => o.kind === 'card' && o.raw.replace(/\D/g, '').includes(m[0])))
        continue;
      out.push({ kind, raw: m[0] });
    }
  return out;
};
export default {
  id: 'pii-chat-scanner',
  order: 160,
  group: 'integrity',
  codes: {
    'B3-091': [
      'P',
      'PII chat scanner: phone / e-mail / ID-like / Luhn-valid card numbers in chat → masked staff alert',
      'pattern-based: will miss spelled-out numbers and flag some 8-digit non-ID numbers',
    ],
  },
  ui: autoUi('pii-chat-scanner', {
    title: 'PII in chat',
    summary:
      'Looks at new chat messages in live classes and flags Kenyan-format phone numbers, e-mail addresses, 8-digit ID-like numbers and payment-card numbers (Luhn-checked). Staff see a masked sample (first 2 + last 2 characters). It flags; it never deletes or edits a message.',
    def: DEF,
    labels: {
      everySec: 'Scan every (s)',
      scanLive: 'Live classes only',
      alsoPrivate: 'Include private messages',
    },
    rows: 'recent',
    cols: [
      { key: 'sessionId', label: 'Class' },
      { key: 'kind', label: 'Type' },
      { key: 'sample', label: 'Masked' },
      { key: 'who', label: 'Posted by' },
      { key: 'ts', label: 'When', fmt: 'time' },
    ],
  }),
  init(ctx) {
    let cursor = Date.now() - 600000;
    const found = [];
    const scan = c => {
      let n = 0;
      const from = cursor;
      cursor = Date.now();
      const live = new Set(ctx.kit.sessionsWhere(s => s.status === 'live').map(s => s.id));
      for (const m of ctx.db
        .t('chat')
        .where(
          x =>
            x.ts > from &&
            !x.deleted &&
            x.text &&
            (c.alsoPrivate || x.kind !== 'private') &&
            (!c.scanLive || live.has(x.sessionId)),
        )) {
        const hits = findPii(m.text);
        if (!hits.length) continue;
        const s = ctx.db.t('sessions').get(m.sessionId);
        const kinds = [...new Set(hits.map(h => h.kind))];
        for (const h of hits) {
          found.unshift({
            sessionId: m.sessionId,
            kind: h.kind,
            sample: mask(h.raw),
            who: m.name,
            userId: m.userId,
            ts: m.ts,
          });
        }
        found.length = Math.min(found.length, 200);
        ctx.kit.alert({
          kind: 'integrity.pii',
          key: 'pii:' + m.id,
          severity: 'warn',
          sessionId: m.sessionId,
          audience: s ? ctx.kit.staffIdsOf(s) : [],
          ttlMs: 3600000,
          text: `${m.name} posted ${kinds.join(' + ')} in chat (${hits.map(h => mask(h.raw)).join(', ')}). Consider deleting the message.`,
        });
        n++;
      }
      return { flagged: n };
    };
    ctx.kit.auto('pii-chat-scanner', DEF, {
      ranges: { everySec: '15..3600' },
      title: 'PII chat scanner',
      every: [60000, scan],
      extra: r => ({
        recent: found
          .filter(f => r.user.role === 'admin' || ctx.kit.relationOf(r.user, f.sessionId))
          .slice(0, 50),
      }),
    });
    ctx.b3.pii = { findPii, mask };
  },
};
