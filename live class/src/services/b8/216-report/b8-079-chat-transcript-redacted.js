// B8-079: a session’s chat as text with phone numbers and e-mail addresses masked, with a SHA-256 and a ledger entry.
import crypto from 'node:crypto';
import { multi, sget } from '../../../lib/b8.js';
export const mask = t =>
  String(t ?? '')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/(\+?\d[\d\s-]{7,}\d)/g, m => (m.replace(/\D/g, '').length >= 9 ? '[phone]' : m));
export default multi({
  id: 'chat-transcript-redacted',
  code: 'B8-079',
  group: 'report8',
  order: 1509,
  scope: 'session',
  who: ['teaching'],
  name: 'Redacted chat transcript: shareable chat text with contact details masked',
  summary:
    'Plain-text transcript of the session chat (deleted messages omitted) in time order. E-mail addresses become [email]; any run of 9 or more digits, with or without + spaces or hyphens, becomes [phone]. The response carries the SHA-256 of exactly the text returned, and every export is written to the ledger with that hash.',
  actions: [
    sget(
      'Redacted transcript',
      '/api/v1/sessions/:sid/b8/chat-redacted',
      { type: 'kv', path: 'result' },
      { who: ['teaching'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b8/chat-redacted', { need: 'teaching' }, r => {
      const rows = ctx.db
        .t('chat')
        .where(m => m.sessionId === r.session.id && m.kind === 'msg' && !m.deleted)
        .sort((a, b) => a.ts - b.ts);
      const text = rows
        .map(
          m =>
            `[${new Date(m.ts + 3 * 3600000).toISOString().slice(11, 16)}] ${m.name || ctx.kit.userName(m.userId)}: ${mask(m.text)}`,
        )
        .join('\n');
      const sha = crypto.createHash('sha256').update(text).digest('hex');
      ctx.kit.audit(
        'chat.exported_redacted',
        { messages: rows.length, sha256: sha },
        { sessionId: r.session.id, actorId: r.user.id, actorRole: r.access?.relation || r.user.role },
      );
      return { result: { messages: rows.length, sha256: sha, text } };
    });
  },
});
