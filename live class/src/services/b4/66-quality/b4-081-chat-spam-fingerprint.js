// B4-081: finds identical or near-identical public chat messages posted repeatedly, by one user or by several.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'chat-spam-fingerprint',
  code: 'B4-081',
  group: 'quality',
  order: 317,
  scope: 'session',
  who: ['staff'],
  name: 'Chat spam fingerprint: repeated normalised messages',
  summary:
    'Normalises each public message (lower case, digits and punctuation removed, spaces collapsed) and counts repeats. A message seen 3+ times is listed with the number of different senders, so copy-paste spam and chain messages can be moderated. Messages under 8 characters are ignored.',
  actions: [
    get(
      'Find repeats',
      '/api/v1/sessions/:sid/b4/chat-repeats',
      tbl('repeats', 'sample|Message', 'count|Times', 'senders|Different senders'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b4/chat-repeats', { need: 'staff' }, r => {
      const g = new Map();
      for (const c of ctx.db
        .t('chat')
        .where(c => c.sessionId === r.session.id && c.kind === 'msg' && !c.deleted && !c.to)) {
        const k = String(c.text)
          .toLowerCase()
          .replace(/[\d\W_]+/g, ' ')
          .trim();
        if (k.length < 8) continue;
        const e = g.get(k) || { sample: String(c.text).slice(0, 100), count: 0, s: new Set() };
        e.count++;
        e.s.add(c.userId);
        g.set(k, e);
      }
      return {
        repeats: [...g.values()]
          .filter(e => e.count >= 3)
          .map(e => ({ sample: e.sample, count: e.count, senders: e.s.size }))
          .sort((a, c) => c.count - a.count),
      };
    });
  },
});
