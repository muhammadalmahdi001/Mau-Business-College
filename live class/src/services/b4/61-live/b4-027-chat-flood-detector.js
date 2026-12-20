// B4-027: detects a student sending a burst of chat messages and alerts staff (with a slow-mode suggestion).
import { autoUi } from '../../../core/kit.js';
const DEF = { windowSec: 30, maxMessages: 6 };
export default {
  id: 'chat-flood-detector',
  order: 237,
  group: 'live',
  codes: {
    'B4-027': ['B', 'Chat flood detector: per-student message burst in a sliding window → staff alert'],
  },
  ui: autoUi('chat-flood-detector', {
    title: 'Chat flood detector',
    summary:
      'Counts each student’s non-deleted messages in the last N seconds in live classes. At or above the limit, staff get one alert per student per 10 minutes naming the student and suggesting they mute or slow the chat. It does not block anything by itself.',
    def: DEF,
    labels: { windowSec: 'Window (s)', maxMessages: 'Messages in window to flag' },
    rows: 'recent',
    cols: [
      { key: 'name', label: 'Student' },
      { key: 'count', label: 'Messages in window' },
      { key: 'title', label: 'Class' },
    ],
  }),
  init(ctx) {
    const T = n => ctx.db.t(n);
    const scan = c => {
      const out = [];
      const since = Date.now() - c.windowSec * 1000;
      for (const s of ctx.kit.sessionsWhere(s => s.status === 'live')) {
        const by = new Map();
        for (const m of T('chat').where(
          m =>
            m.sessionId === s.id && m.ts >= since && !m.deleted && m.role === 'student' && m.kind === 'msg',
        ))
          by.set(m.userId, (by.get(m.userId) || 0) + 1);
        for (const [u, n] of by) if (n >= c.maxMessages) out.push({ s, u, n });
      }
      return out;
    };
    ctx.kit.auto('chat-flood-detector', DEF, {
      ranges: { windowSec: '5..300', maxMessages: '3..100' },
      title: 'Chat flood detector',
      every: [
        10000,
        c => {
          let alerts = 0;
          for (const x of scan(c)) {
            const a = ctx.kit.alert({
              kind: 'chat_flood',
              key: `chat_flood:${x.s.id}:${x.u}`,
              ttlMs: 10 * 60000,
              severity: 'warn',
              sessionId: x.s.id,
              text: `${ctx.kit.userName(x.u)} sent ${x.n} messages in ${c.windowSec}s. Consider muting them or slowing the chat.`,
              data: { userId: x.u },
            });
            if (!a.duplicate) alerts++;
          }
          return { alerts };
        },
      ],
      extra: (r, c) => ({
        recent: scan(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(x => ({ name: ctx.kit.userName(x.u), count: x.n, title: ctx.kit.cls(x.s).title })),
      }),
    });
  },
};
