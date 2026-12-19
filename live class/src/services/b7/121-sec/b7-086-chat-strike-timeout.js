// B7-086: a student whose messages are removed by staff several times in an hour is automatically muted in chat for a while, longer each time.
import { svc, get, act, tbl, kv, F, b7t, MINUTE } from '../../../lib/b7.js';
export default svc({
  id: 'chat-strike-timeout',
  code: 'B7-086',
  group: 'sec7',
  order: 952,
  scope: 'session',
  who: ['staff'],
  name: 'Chat strike timeout: repeated removed messages mute a student in chat for 5, 10, then 20 minutes',
  summary:
    'Each message removal by staff is a strike for the author. Three strikes in 60 minutes in one class start a chat timeout: 5 minutes the first time, 10 the second, 20 after that. During a timeout the student’s chat posts get 403 chat_timeout with the minutes left; the student and the lead are told. Staff can lift a timeout at any time. Strikes and timeouts are ledgered.',
  actions: [
    get(
      'Timeouts',
      '/api/v1/sessions/:sid/b7/chat-timeouts',
      tbl('rows', 'name|Student', 'until|Muted until|time', 'strikes|Strikes', 'level|Timeout number'),
      { auto: true, who: ['staff'] },
    ),
    act('lift', 'Lift a timeout', 'POST', '/api/v1/sessions/:sid/b7/chat-timeouts/lift', kv(), {
      who: ['staff'],
      fields: [{ name: 'userId', label: 'Student', ref: 'students', optional: false }],
    }),
  ],
  init(ctx) {
    const T = b7t(ctx)('chat_timeouts');
    const cfg = ctx.kit.cfg('chat-strike-timeout', { strikes: 3, windowMin: 60, baseMin: 5 });
    const active = (sid, uid) =>
      T.find(x => x.sessionId === sid && x.userId === uid && x.until > Date.now() && !x.lifted);
    const M = ctx.db.t('moderation');
    const origInsert = M.insert.bind(M);
    M.insert = row => {
      const rec = origInsert(row);
      try {
        if (row.action === 'delete_message' && row.targetUser) {
          const c = cfg.get();
          const n = M.count(
            m =>
              m.sessionId === row.sessionId &&
              m.targetUser === row.targetUser &&
              m.action === 'delete_message' &&
              Date.now() - m.ts < c.windowMin * MINUTE,
          );
          if (n >= c.strikes && !active(row.sessionId, row.targetUser)) {
            const level = T.count(x => x.sessionId === row.sessionId && x.userId === row.targetUser) + 1;
            const mins = c.baseMin * 2 ** Math.min(level - 1, 2);
            const t = T.insert({
              sessionId: row.sessionId,
              userId: row.targetUser,
              until: Date.now() + mins * MINUTE,
              strikes: n,
              level,
            });
            const s = ctx.db.t('sessions').get(row.sessionId);
            ctx.notify([row.targetUser], {
              type: 'chat.timeout',
              sessionId: row.sessionId,
              title: 'Chat paused',
              body: `Several of your messages were removed. Chat is paused for ${mins} minutes.`,
              dedupeKey: 'b7to:' + t.id,
            });
            if (s)
              ctx.notify([ctx.kit.leadIdOf(s)], {
                type: 'chat.timeout.staff',
                sessionId: s.id,
                title: 'Student muted in chat',
                body: `${ctx.kit.userName(row.targetUser)} was muted in chat for ${mins} minutes after ${n} removed messages.`,
                dedupeKey: 'b7tos:' + t.id,
              });
            ctx.audit.append({
              type: 'b7.chat.timeout',
              sessionId: row.sessionId,
              targetId: row.targetUser,
              payload: { strikes: n, minutes: mins, level },
            });
          }
        }
      } catch {}
      return rec;
    };
    ctx.hooks.around.push(async (r, rt, next) => {
      if (rt.method === 'POST' && rt.p === '/api/v1/sessions/:sid/chat' && r.user) {
        const t = active(r.params.sid, r.user.id);
        if (t)
          throw new ctx.HttpError(403, 'chat_timeout', {
            minutesLeft: Math.ceil((t.until - Date.now()) / MINUTE),
          });
      }
      return next();
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b7/chat-timeouts', { need: 'staff' }, r => ({
      rows: T.where(x => x.sessionId === r.session.id && x.until > Date.now() && !x.lifted).map(x => ({
        name: ctx.kit.userName(x.userId),
        until: x.until,
        strikes: x.strikes,
        level: x.level,
        userId: x.userId,
      })),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/b7/chat-timeouts/lift', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { userId: 'str:1..64' });
      const t = active(r.session.id, b.userId);
      if (!t) throw new ctx.HttpError(404, 'no_active_timeout');
      T.update(t.id, { lifted: true });
      ctx.log.audit(r, 'b7.chat.timeout_lifted', {}, b.userId);
      return { lifted: true };
    });
  },
});
