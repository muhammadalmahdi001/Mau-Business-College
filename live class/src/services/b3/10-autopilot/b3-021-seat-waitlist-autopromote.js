// B3-021: when a class is full, eligible people join an ordered waitlist (role priority, then first come first served) and are promoted automatically when a seat frees.
import { autoUi } from '../../../core/kit.js';
const DEF = { enabled: true, holdMin: 10 };
const PRIO = { student: 0, observer: 1, guest: 2 };
export default {
  id: 'seat-waitlist-autopromote',
  order: 119,
  group: 'autopilot',
  codes: {
    'B3-021': [
      'P',
      'Seat waitlist: queue when full, automatic promotion by role priority and wait time',
      'Pre-join waitlist UI (classroom.js) is not exercised in a real browser',
    ],
  },
  ui: {
    ...autoUi('seat-waitlist-autopromote', {
      title: 'Seat waitlist',
      summary:
        'Hard limit is 21 humans. Authorised people who hit "session full" can queue; the first eligible one is admitted the moment a seat frees (students before observers before guests).',
      def: DEF,
      labels: { enabled: 'Promote automatically', holdMin: 'Drop entries not promoted after (min)' },
      rows: 'queues',
      cols: [
        { key: 'title', label: 'Class' },
        { key: 'size', label: 'In queue' },
        { key: 'next', label: 'Next up' },
      ],
    }),
    scope: 'session',
    who: ['any'],
    actions: [
      {
        id: 'me',
        label: 'My waitlist position',
        method: 'GET',
        path: '/api/v1/sessions/:sid/waitlist/me',
        fields: [],
        render: { type: 'kv' },
      },
      {
        id: 'queue',
        label: 'Waitlist (staff)',
        who: ['staff'],
        method: 'GET',
        path: '/api/v1/sessions/:sid/waitlist',
        fields: [],
        render: {
          type: 'table',
          rows: 'queue',
          cols: [
            { key: 'position', label: '#' },
            { key: 'name', label: 'Name' },
            { key: 'role', label: 'Role' },
            { key: 'since', label: 'Since', fmt: 'time' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const Q = () => ctx.db.t('b3_waitlist');
    const open = sid =>
      Q()
        .where(x => x.sessionId === sid && x.status === 'queued')
        .sort((a, b) => (PRIO[a.role] ?? 9) - (PRIO[b.role] ?? 9) || a.createdAt - b.createdAt);
    ctx.route('POST', '/api/v1/sessions/:sid/waitlist/join', { need: 'access' }, r => {
      if (!['open', 'live', 'paused'].includes(r.session.status))
        throw new ctx.HttpError(409, 'session_not_running');
      if (r.member) throw new ctx.HttpError(409, 'already_in_session');
      if (ctx.seats.occupied(r.session.id) < ctx.seats.limit(r.cls))
        throw new ctx.HttpError(409, 'seats_available_join_normally');
      if (ctx.kit.isStaffRel(r.access.relation) && false) return {};
      let e = Q().find(x => x.sessionId === r.session.id && x.userId === r.user.id && x.status === 'queued');
      if (!e)
        e = Q().insert({
          sessionId: r.session.id,
          userId: r.user.id,
          role: r.access.relation,
          name: r.user.name,
          status: 'queued',
        });
      return {
        position: open(r.session.id).findIndex(x => x.id === e.id) + 1,
        size: open(r.session.id).length,
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/waitlist/me', { need: 'access' }, r => {
      const i = open(r.session.id).findIndex(x => x.userId === r.user.id);
      return {
        queued: i >= 0,
        position: i + 1 || null,
        size: open(r.session.id).length,
        seatsFree: Math.max(0, ctx.seats.limit(r.cls) - ctx.seats.occupied(r.session.id)),
      };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/waitlist/leave', { need: 'access' }, r => {
      for (const x of Q().where(
        x => x.sessionId === r.session.id && x.userId === r.user.id && x.status === 'queued',
      ))
        Q().update(x.id, { status: 'left' });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/waitlist', { need: 'staff' }, r => ({
      queue: open(r.session.id).map((x, i) => ({
        position: i + 1,
        name: x.name,
        role: x.role,
        since: x.createdAt,
      })),
    }));
    const { cfg } = ctx.kit.auto('seat-waitlist-autopromote', DEF, {
      ranges: { holdMin: '1..240' },
      title: 'Seat waitlist promotion',
      every: [
        5000,
        c => {
          let promoted = 0,
            dropped = 0;
          if (!c.enabled) return { disabled: true };
          for (const s of ctx.kit.sessionsWhere(x => ['open', 'live', 'paused'].includes(x.status))) {
            const cls = ctx.kit.cls(s);
            for (const x of open(s.id)) {
              if (Date.now() - x.createdAt > c.holdMin * 60000) {
                Q().update(x.id, { status: 'expired' });
                dropped++;
                continue;
              }
              if (ctx.seats.occupied(s.id) >= ctx.seats.limit(cls)) break;
              const u = ctx.kit.user(x.userId);
              try {
                ctx.seats.admit(s, cls, u, x.role, { actor: 'system' });
                Q().update(x.id, { status: 'promoted', promotedAt: Date.now() });
                ctx.rt.publish(s.id, 'admission.decision', { decision: 'admitted' }, { to: [u.id] });
                ctx.rt.publish(s.id, 'roster.changed', { userId: u.id, state: 'active' });
                ctx.kit.audit(
                  'admission.granted',
                  { role: x.role, via: 'waitlist' },
                  { sessionId: s.id, targetId: u.id },
                );
                ctx.notify([u.id], {
                  type: 'waitlist.promoted',
                  title: 'A seat opened',
                  body: `You have been admitted to ${cls.title}.`,
                  sessionId: s.id,
                  dedupeKey: 'wl:' + x.id,
                });
                promoted++;
              } catch {
                break;
              }
            }
          }
          return { promoted, dropped };
        },
      ],
      extra: r => ({
        queues: ctx.kit
          .sessionsWhere(x => open(x.id).length && ctx.kit.mineOrAdmin(r, x))
          .map(s => ({ title: ctx.kit.cls(s).title, size: open(s.id).length, next: open(s.id)[0]?.name })),
      }),
    });
  },
};
