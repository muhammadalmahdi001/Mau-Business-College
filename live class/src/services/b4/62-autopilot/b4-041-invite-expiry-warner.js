// B4-041: tells whoever created an invite that it is about to expire unused.
import { autoUi } from '../../../core/kit.js';
const DEF = { warnMin: 30 };
export default {
  id: 'invite-expiry-warner',
  order: 256,
  group: 'autopilot2',
  codes: { 'B4-041': ['B', 'Invite expiry warner: unused invite about to expire → creator told once'] },
  ui: autoUi('invite-expiry-warner', {
    title: 'Invite expiry warner',
    summary:
      'Invites that are still unused and expire within the configured minutes: the person who created each gets one notification naming the invited person and class (dedupe per invite).',
    def: DEF,
    labels: { warnMin: 'Warn when expiring within (min)' },
    rows: 'expiring',
    cols: [
      { key: 'who', label: 'Invited' },
      { key: 'title', label: 'Class' },
      { key: 'inMin', label: 'Expires in (min)' },
    ],
  }),
  init(ctx) {
    const find = c =>
      ctx.db
        .t('invites')
        .where(i => !i.usedAt && i.exp > Date.now() && i.exp - Date.now() <= c.warnMin * 60000);
    ctx.kit.auto('invite-expiry-warner', DEF, {
      ranges: { warnMin: '5..1440' },
      title: 'Invite expiry warner',
      every: [
        60000,
        c => {
          let sent = 0;
          for (const i of find(c)) {
            const s = ctx.db.t('sessions').get(i.sessionId);
            if (!s) continue;
            sent += ctx.notify([i.createdBy], {
              type: 'b4.invite_expiring',
              title: 'Invite about to expire',
              body: `The invite for ${ctx.kit.userName(i.userId)} to ${ctx.kit.cls(s)?.title} expires soon and has not been used.`,
              sessionId: s.id,
              dedupeKey: 'b4inv:' + i.id,
            }).length;
          }
          return { sent };
        },
      ],
      extra: (r, c) => ({
        expiring: find(c)
          .filter(i => r.user.role === 'admin' || i.createdBy === r.user.id)
          .map(i => ({
            who: ctx.kit.userName(i.userId),
            title: ctx.kit.cls(ctx.db.t('sessions').get(i.sessionId) || {})?.title || '—',
            inMin: Math.round((i.exp - Date.now()) / 60000),
          })),
      }),
    });
  },
};
