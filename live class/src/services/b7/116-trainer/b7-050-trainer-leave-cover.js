// B7-050: a trainer’s leave blocks new bookings in those dates and automatically proposes a substitute for each class already booked.
import { svc, get, act, tbl, kv, F, b7t, DAY_MS } from '../../../lib/b7.js';
export default svc({
  id: 'trainer-leave-cover',
  code: 'B7-050',
  group: 'trainer7',
  order: 871,
  who: ['trainer', 'admin'],
  name: 'Trainer leave and automatic cover: bookings blocked, substitutes proposed for classes already booked',
  summary:
    'A trainer (or an administrator for them) records leave dates with a short category. From then on no class can be booked for that trainer inside the dates. Every 30 minutes each class already booked in the leave window without a substitute gets a pending substitution request for the free eligible trainer with the lightest week; administrators are alerted to approve.',
  actions: [
    act('add', 'Record leave', 'POST', '/api/v1/b7/trainer/leave', kv('leave'), {
      fields: [
        { name: 'from', label: 'From', type: 'date', optional: false },
        { name: 'to', label: 'To (inclusive)', type: 'date', optional: false },
        F.sel('kind', 'Category', ['annual', 'sick', 'study', 'other'], 'annual'),
        { name: 'trainerId', label: 'Trainer (admin only)', ref: 'trainers', optional: true },
      ],
    }),
    get(
      'Leave and cover',
      '/api/v1/b7/trainer/leave',
      tbl(
        'rows',
        'name|Trainer',
        'from|From|date',
        'to|To|date',
        'kind|Category',
        'affected|Classes affected',
        'covered|With a substitute request',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = b7t(ctx)('leaves');
    const endOf = l => l.to + DAY_MS - 1;
    const onLeave = (uid, s, e) =>
      T.find(l => l.userId === uid && !l.cancelled && s <= endOf(l) && e >= l.from);
    ctx.conflictChecks.push(({ leadId, coIds = [], start, end }) =>
      [leadId, ...coIds].filter(Boolean).flatMap(u => {
        const l = onLeave(u, start, end);
        return l ? [{ kind: 'trainer_leave', userId: u, leaveId: l.id, title: 'Trainer on leave' }] : [];
      }),
    );
    const affected = l =>
      ctx.db
        .t('sessions')
        .where(
          s =>
            ['scheduled', 'open'].includes(s.status) &&
            s.plannedStart >= l.from &&
            s.plannedStart <= endOf(l) &&
            (s.substituteLeadId || ctx.db.t('classes').get(s.classId)?.leadId) === l.userId,
        );
    const cover = () => {
      let n = 0;
      for (const l of T.where(l => !l.cancelled && endOf(l) > Date.now()))
        for (const s of affected(l)) {
          const S = ctx.db.t('substitutions');
          if (S.find(x => x.sessionId === s.id && ['pending', 'approved'].includes(x.status))) continue;
          const c = ctx.db.t('classes').get(s.classId);
          const cands = ctx.db.t('users').where(
            u =>
              u.role === 'trainer' &&
              u.active &&
              u.id !== l.userId &&
              ctx.portal.trainerAssigned(u.externalId, c.cohortId) &&
              !ctx.conflicts.find({
                leadId: u.id,
                coIds: [],
                start: s.plannedStart,
                end: s.plannedEnd,
                exclude: s.id,
              }).length &&
              !onLeave(u.id, s.plannedStart, s.plannedEnd),
          );
          if (!cands.length) {
            ctx.kit.alert({
              kind: 'trainer.no_cover',
              severity: 'warning',
              sessionId: s.id,
              key: 'nocover:' + s.id,
              text: `No free trainer found to cover ${c.title} while the lead is on leave.`,
              alsoAdmins: true,
            });
            continue;
          }
          const load = u =>
            ctx.db
              .t('sessions')
              .count(
                x =>
                  ['scheduled', 'open'].includes(x.status) &&
                  x.plannedStart > Date.now() &&
                  x.plannedStart < Date.now() + 7 * DAY_MS &&
                  (x.substituteLeadId || ctx.db.t('classes').get(x.classId)?.leadId) === u.id,
              );
          cands.sort((a, b) => load(a) - load(b));
          S.insert({
            sessionId: s.id,
            substituteId: cands[0].id,
            requestedBy: l.userId,
            reason: 'Automatic cover for approved leave',
            status: 'pending',
            auto: true,
          });
          ctx.kit.alert({
            kind: 'trainer.cover_proposed',
            severity: 'info',
            key: 'cover:' + s.id,
            text: `Proposed ${cands[0].name} to cover ${c.title}; approve the substitution to confirm.`,
            audience: 'admins',
          });
          n++;
        }
      return n;
    };
    ctx.kit.every('trainer-leave-cover', 1800000, () => ({ proposed: cover() }), {
      title: 'Trainer leave cover',
    });
    ctx.b7 = ctx.b7 || {};
    ctx.b7.coverNow = cover;
    ctx.route(
      'POST',
      '/api/v1/b7/trainer/leave',
      { need: 'any', roles: ['trainer', 'admin'], status: 201 },
      r => {
        const b = ctx.validate(r.body, {
          from: 'str:8..30',
          to: 'str:8..30',
          kind: 'enum:annual|sick|study|other?',
          trainerId: 'str:1..64?',
        });
        const f = Date.parse(b.from + (b.from.length === 10 ? 'T00:00:00+03:00' : '')),
          t = Date.parse(b.to + (b.to.length === 10 ? 'T00:00:00+03:00' : ''));
        if (!Number.isFinite(f) || !Number.isFinite(t) || t < f) throw new ctx.HttpError(400, 'bad_dates');
        const uid = r.user.role === 'admin' && b.trainerId ? b.trainerId : r.user.id;
        if (ctx.db.t('users').get(uid)?.role !== 'trainer') throw new ctx.HttpError(404, 'trainer_not_found');
        const l = T.insert({ userId: uid, from: f, to: t, kind: b.kind || 'annual', by: r.user.id });
        const n = cover();
        ctx.log.audit(
          r,
          'b7.leave.recorded',
          { from: f, to: t, kind: l.kind, affected: affected(l).length },
          uid,
        );
        return { leave: l, affected: affected(l).length, proposed: n };
      },
    );
    ctx.route('GET', '/api/v1/b7/trainer/leave', { need: 'any', roles: ['trainer', 'admin'] }, r => ({
      rows: T.where(l => !l.cancelled && (r.user.role === 'admin' || l.userId === r.user.id))
        .sort((a, b) => a.from - b.from)
        .map(l => {
          const af = affected(l);
          return {
            id: l.id,
            name: ctx.kit.userName(l.userId),
            from: l.from,
            to: l.to,
            kind: l.kind,
            affected: af.length,
            covered: af.filter(s =>
              ctx.db
                .t('substitutions')
                .find(x => x.sessionId === s.id && ['pending', 'approved'].includes(x.status)),
            ).length,
          };
        }),
    }));
  },
});
