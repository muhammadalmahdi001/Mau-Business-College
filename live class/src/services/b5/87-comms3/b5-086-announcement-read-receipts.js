// B5-086: students confirm each announcement with one tap; staff see who has and has not read it. Closes the "announcements carry no read tracking" gap without touching the chat store.
import { svc, act, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'announcement-read-receipts',
  code: 'B5-086',
  group: 'comms3',
  scope: 'session',
  order: 440,
  who: ['member'],
  st: 'K',
  live: 'live/b5-086-ack.js',
  name: 'Announcement read receipts: who has seen each announcement',
  limit:
    'TEST IN BROWSER: the “Got it” banner (frontend/js/live/b5-086-ack.js) must appear in a live class for an unconfirmed announcement, disappear after the tap, and refresh when a new announcement is pushed. Server routes are smoke-tested.',
  summary:
    'Every announcement posted in the class can be confirmed by each student once. Staff see, per announcement, confirmed ÷ active students and the first ten names still unconfirmed. Confirmation is a receipt only — it never blocks anything.',
  actions: [
    act(
      'pending',
      'My unconfirmed announcements',
      'GET',
      '/api/v1/sessions/:sid/b5/announcement-pending',
      tbl('rows', 'text|Announcement', 'ts|Posted|time'),
      { who: ['student'], auto: true },
    ),
    act(
      'reads',
      'Read status',
      'GET',
      '/api/v1/sessions/:sid/b5/announcement-reads',
      tbl(
        'rows',
        'text|Announcement',
        'ts|Posted|time',
        'acked|Confirmed',
        'active|Active students',
        'pct|%',
        'unread|Not yet confirmed',
      ),
      { who: ['staff'], auto: true },
    ),
  ],
  init(ctx) {
    const A = () => ctx.db.t('b5_ann_ack');
    const anns = sid =>
      ctx.db
        .t('chat')
        .where(c => c.sessionId === sid && c.kind === 'announce' && !c.deleted)
        .sort((a, b) => a.ts - b.ts);
    ctx.route('POST', '/api/v1/sessions/:sid/b5/announcement-ack', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { messageId: 'str:1..64' });
      const m = ctx.db.t('chat').get(b.messageId);
      ctx.kit.need(m && m.sessionId === r.session.id && m.kind === 'announce', 404, 'announcement_not_found');
      if (!A().find(x => x.messageId === m.id && x.userId === r.user.id))
        A().insert({ sessionId: r.session.id, messageId: m.id, userId: r.user.id, at: Date.now() });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b5/announcement-pending', { need: 'member' }, r => {
      const mine = new Set(
        A()
          .where(x => x.sessionId === r.session.id && x.userId === r.user.id)
          .map(x => x.messageId),
      );
      const rows = anns(r.session.id)
        .filter(m => !mine.has(m.id))
        .map(m => ({ id: m.id, text: String(m.text).slice(0, 300), ts: m.ts }));
      return { rows };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b5/announcement-reads', { need: 'staff' }, r => {
      const act = ctx.kit.membersOf(r.session.id, m => m.role === 'student' && m.state === 'active');
      const rows = anns(r.session.id).map(m => {
        const ack = new Set(
          A()
            .where(x => x.messageId === m.id)
            .map(x => x.userId),
        );
        const un = act.filter(x => !ack.has(x.userId));
        return {
          text: String(m.text).slice(0, 100),
          ts: m.ts,
          acked: act.length - un.length,
          active: act.length,
          pct: act.length ? Math.round((1000 * (act.length - un.length)) / act.length) / 10 : null,
          unread:
            un
              .slice(0, 10)
              .map(x => x.displayName)
              .join(', ') + (un.length > 10 ? '…' : ''),
        };
      });
      return { rows };
    });
  },
});
