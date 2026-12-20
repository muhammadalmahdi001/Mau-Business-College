// B5-087: autonomous: students who have not confirmed an announcement after N minutes get one reminder, once per announcement.
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 15, withinHours: 24 };
export default {
  id: 'unread-announcement-chaser',
  order: 441,
  group: 'comms3',
  codes: {
    'B5-087': ['B', 'Unread-announcement chaser: one reminder per student per unconfirmed announcement'],
  },
  ui: autoUi('unread-announcement-chaser', {
    title: 'Unread-announcement chaser',
    summary:
      'Uses the receipts from B5-086. For announcements older than N minutes (and younger than the window) in live or recently ended classes, each rostered student without a receipt gets one notification quoting the start of the announcement.',
    def: DEF,
    labels: { afterMin: 'Wait before chasing (min)', withinHours: 'Only announcements newer than (h)' },
    rows: 'pending',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'text', label: 'Announcement' },
      { key: 'unread', label: 'Unconfirmed students' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const now = Date.now(),
        out = [];
      for (const m of ctx.db
        .t('chat')
        .where(
          m =>
            m.kind === 'announce' &&
            !m.deleted &&
            now - m.ts >= c.afterMin * 60000 &&
            now - m.ts <= c.withinHours * 3600000,
        )) {
        const s = ctx.db.t('sessions').get(m.sessionId);
        if (!s || !['live', 'ended'].includes(s.status)) continue;
        const ack = new Set(
          ctx.db
            .t('b5_ann_ack')
            .where(x => x.messageId === m.id)
            .map(x => x.userId),
        );
        const un = ctx.kit
          .rosterOf(s)
          .filter(u => ctx.db.t('users').get(u)?.role === 'student' && !ack.has(u));
        if (un.length)
          out.push({
            s,
            m,
            un,
            title: ctx.kit.cls(s).title,
            text: String(m.text).slice(0, 80),
            unread: un.length,
          });
      }
      return out;
    };
    ctx.kit.auto('unread-announcement-chaser', DEF, {
      ranges: { afterMin: '1..1440', withinHours: '1..168' },
      title: 'Unread-announcement chaser',
      every: [
        300000,
        c => {
          let sent = 0;
          for (const x of find(c))
            for (const u of x.un)
              sent += ctx.notify([u], {
                type: 'b5.announcement_chase',
                title: 'Please read the class announcement',
                body: `${x.title}: “${x.text}”`,
                sessionId: x.s.id,
                dedupeKey: `b5ann:${x.m.id}:${u}`,
              }).length;
          return { sent };
        },
      ],
      extra: (r, c) => ({
        pending: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ s, m, un, ...x }) => x),
      }),
    });
  },
};
