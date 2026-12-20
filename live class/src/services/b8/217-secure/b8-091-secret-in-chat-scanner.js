// B8-091: chat messages that look like they contain a password, key, token or card number are flagged (kind only, never the text) and the lead is told.
import { watched, b8t } from '../../../lib/b8.js';
const luhn = d => {
  let s = 0,
    alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = +d[i];
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    s += n;
    alt = !alt;
  }
  return s % 10 === 0;
};
export const kinds = text => {
  const t = String(text || ''),
    k = [];
  if (/AKIA[0-9A-Z]{16}/.test(t)) k.push('cloud key');
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t)) k.push('private key');
  if (/\beyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]{8,}/.test(t)) k.push('login token');
  if (/\b(password|passwd|pwd|secret|api[_ -]?key|token)\b\s*(is|:|=)\s*\S{6,}/i.test(t))
    k.push('password or secret');
  for (const m of t.matchAll(/(?:\d[ -]?){13,19}/g)) {
    const d = m[0].replace(/\D/g, '');
    if (d.length >= 13 && d.length <= 19 && luhn(d)) {
      k.push('card number');
      break;
    }
  }
  return k;
};
export default watched({
  id: 'secret-in-chat-scanner',
  code: 'B8-091',
  group: 'secure8',
  order: 1607,
  everyMs: 120000,
  path: '/api/v1/b8/secure/chat-secrets',
  who: ['admin'],
  need: { need: 'admin' },
  name: 'Secret-in-chat scanner: passwords, keys and card numbers typed into class chat',
  summary:
    'Every two minutes new, undeleted chat messages are checked for cloud keys, private-key headers, login tokens, “password: …” style statements and Luhn-valid card numbers. A hit stores only the kind, class and time (never the message), and the class lead gets one notification per message asking them to remove it and tell the person to change the secret. Nothing is deleted automatically.',
  cols: [
    { key: 'at', label: 'When', fmt: 'time' },
    { key: 'class', label: 'Class' },
    { key: 'kind', label: 'Kind' },
  ],
  run(ctx, r) {
    const F = b8t(ctx)('chat_secrets'),
      W = b8t(ctx)('chat_secret_mark');
    if (r.system) {
      const mark = W.all()[0] || W.insert({ ts: 0 });
      let hi = mark.ts;
      for (const c of ctx.db
        .t('chat')
        .where(c => c.kind === 'msg' && !c.deleted && c.ts > mark.ts)
        .sort((a, b) => a.ts - b.ts)) {
        hi = Math.max(hi, c.ts);
        const k = kinds(c.text);
        if (!k.length || F.find(f => f.chatId === c.id)) continue;
        F.insert({ chatId: c.id, sessionId: c.sessionId, kind: k.join(', '), ts: c.ts });
        const s = ctx.db.t('sessions').get(c.sessionId);
        if (s)
          ctx.notify([ctx.kit.leadIdOf(s)], {
            type: 'secure.secret_in_chat',
            sessionId: s.id,
            title: 'A chat message may contain a secret',
            body: `A message looks like it holds a ${k.join(', ')}. Remove it and ask the sender to change it.`,
            dedupeKey: 'b8secret:' + c.id,
          });
      }
      W.update(mark.id, { ts: hi });
    }
    const rows = F.all()
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 200)
      .map(f => ({
        at: f.ts,
        class: ctx.kit.cls(ctx.db.t('sessions').get(f.sessionId) || {})?.title || '',
        kind: f.kind,
      }));
    return { rows, summary: `${rows.length} flagged message(s).` };
  },
});
