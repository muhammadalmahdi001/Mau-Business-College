// B3-020: expires waiting-room entries nobody answered within N minutes (and tells the person), optionally auto-admits enrolled students when seats are free.
import { autoUi } from '../../../core/kit.js';
const DEF = { expireMin: 15, autoAdmitEnrolled: false };
export default {
  id: 'lobby-sweeper',
  order: 118,
  group: 'autopilot',
  codes: {
    'B3-020': [
      'B',
      'Waiting-room sweeper: expire stale waiters with notice; optional auto-admit of enrolled students when seats free',
    ],
  },
  ui: autoUi('lobby-sweeper', {
    title: 'Waiting-room sweeper',
    summary:
      'Waiting entries older than N minutes are released with a notification so the person can rejoin. Auto-admit (off by default, trainer-controlled rooms) admits enrolled students while seats remain.',
    def: DEF,
    labels: { expireMin: 'Expire waiting after (min)', autoAdmitEnrolled: 'Auto-admit enrolled students' },
    rows: 'waiting',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'name', label: 'Waiting person' },
      { key: 'waitMin', label: 'Waiting (min)' },
    ],
  }),
  init(ctx) {
    const waiting = () =>
      ctx.db
        .t('memberships')
        .where(m => m.state === 'waiting')
        .map(m => ({ m, s: ctx.db.t('sessions').get(m.sessionId) }))
        .filter(x => x.s && ['open', 'live', 'paused'].includes(x.s.status));
    const age = m => Date.now() - (m.requestedAt || m.createdAt);
    ctx.kit.auto('lobby-sweeper', DEF, {
      ranges: { expireMin: '1..240' },
      title: 'Waiting-room sweeper',
      every: [
        20000,
        c => {
          let expired = 0,
            admitted = 0;
          for (const { m, s } of waiting()) {
            const cls = ctx.kit.cls(s),
              user = ctx.kit.user(m.userId);
            if (!user) continue;
            if (
              c.autoAdmitEnrolled &&
              m.role === 'student' &&
              ctx.seats.occupied(s.id) < ctx.seats.limit(cls)
            ) {
              try {
                ctx.seats.admit(s, cls, user, m.role, { actor: 'system', displayName: m.displayName });
                ctx.rt.publish(s.id, 'admission.decision', { decision: 'admitted' }, { to: [user.id] });
                ctx.rt.publish(s.id, 'roster.changed', { userId: user.id, state: 'active' });
                ctx.kit.audit(
                  'admission.granted',
                  { role: m.role, via: 'auto_lobby' },
                  { sessionId: s.id, targetId: user.id },
                );
                admitted++;
                continue;
              } catch {
                /* full: fall through to expiry rule */
              }
            }
            if (age(m) >= c.expireMin * 60000) {
              ctx.seats.setState(m, 'left', {
                actor: 'system',
                type: 'waiting_expired',
                reason: 'waiting_room_timeout',
              });
              ctx.rt.publish(
                s.id,
                'admission.decision',
                { decision: 'rejected', reason: 'Waiting room timed out. You can ask to join again.' },
                { to: [user.id] },
              );
              ctx.notify([user.id], {
                type: 'admission.expired',
                title: 'Waiting room timed out',
                body: `Nobody admitted you to ${cls.title} in time. Try joining again.`,
                sessionId: s.id,
                dedupeKey: 'lobbyx:' + m.id + ':' + (m.requestedAt || m.createdAt),
              });
              expired++;
            }
          }
          return { expired, admitted };
        },
      ],
      extra: r => ({
        waiting: waiting()
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ m, s }) => ({
            title: ctx.kit.cls(s).title,
            name: m.displayName,
            waitMin: Math.round(age(m) / 60000),
          })),
      }),
    });
  },
};
