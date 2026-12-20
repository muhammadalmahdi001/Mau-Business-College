// L7-003: office hours. A trainer offers consultation slots; students book one, cancel, and the trainer marks who came.
// Slots are not tied to a class, so a student can ask for help between lessons.
const HOUR = 3600000;

export default {
  id: 'l7-office-hours',
  order: 7303,
  group: 'l7',
  codes: {
    'L7-003': [
      'B',
      'Office hours: trainers offer consultation slots, students book and cancel, trainers mark attendance',
    ],
  },
  init(ctx) {
    const S = () => ctx.db.t('l7_slots'),
      B = () => ctx.db.t('l7_bookings');
    const live = id => B().where(b => b.slotId === id && b.status === 'booked');
    const view = (x, uid) => {
      const bs = live(x.id);
      return {
        id: x.id,
        trainerId: x.trainerId,
        trainer: ctx.kit.userName(x.trainerId),
        startsAt: x.startsAt,
        endsAt: x.endsAt,
        topic: x.topic,
        mode: x.mode,
        place: x.place,
        capacity: x.capacity,
        booked: bs.length,
        left: Math.max(0, x.capacity - bs.length),
        mine: bs.some(b => b.userId === uid),
        cancelled: !!x.cancelledAt,
      };
    };
    const own = r => {
      const x = S().get(r.params.id);
      if (!x || (x.trainerId !== r.user.id && r.user.role !== 'admin'))
        throw new ctx.HttpError(404, 'slot_not_found');
      return x;
    };

    ctx.route('POST', '/api/v1/l7/office-hours', { need: 'trainer', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        startsAt: 'num:1..99999999999999',
        minutes: 'int:10..180',
        capacity: 'int:1..10',
        topic: 'str:0..120?',
        mode: 'enum:online|in_person',
        place: 'str:0..120?',
      });
      if (b.startsAt < Date.now() - 60000) throw new ctx.HttpError(400, 'slot_in_the_past');
      const endsAt = b.startsAt + b.minutes * 60000;
      const clash = S().where(
        x => x.trainerId === r.user.id && !x.cancelledAt && x.startsAt < endsAt && x.endsAt > b.startsAt,
      )[0];
      if (clash) throw new ctx.HttpError(409, 'overlaps_another_slot', { slotId: clash.id });
      const x = S().insert({
        trainerId: r.user.id,
        startsAt: b.startsAt,
        endsAt,
        capacity: b.capacity,
        topic: b.topic || '',
        mode: b.mode,
        place: b.place || '',
        createdAt: Date.now(),
      });
      return { slot: view(x, r.user.id) };
    });
    ctx.route('GET', '/api/v1/l7/office-hours', { need: 'any' }, r => {
      const t = r.query.trainerId,
        now = Date.now();
      return {
        slots: S()
          .where(x => !x.cancelledAt && x.endsAt > now && (!t || x.trainerId === t))
          .sort((a, b) => a.startsAt - b.startsAt)
          .slice(0, 100)
          .map(x => view(x, r.user.id)),
      };
    });
    ctx.route('GET', '/api/v1/l7/office-hours/mine', { need: 'any' }, r => {
      const now = Date.now();
      if (['trainer', 'admin'].includes(r.user.role))
        return {
          role: 'trainer',
          slots: S()
            .where(x => x.trainerId === r.user.id && x.endsAt > now - 7 * 24 * HOUR)
            .sort((a, b) => a.startsAt - b.startsAt)
            .map(x => view(x, r.user.id)),
        };
      const rows = B()
        .where(b => b.userId === r.user.id && b.status !== 'cancelled')
        .map(b => ({ b, x: S().get(b.slotId) }))
        .filter(q => q.x && !q.x.cancelledAt);
      return {
        role: 'student',
        bookings: rows
          .sort((a, c) => a.x.startsAt - c.x.startsAt)
          .map(({ b, x }) => ({ ...view(x, r.user.id), note: b.note, attended: b.attended ?? null })),
      };
    });
    ctx.route('POST', '/api/v1/l7/office-hours/:id/book', { need: 'any' }, r => {
      if (r.user.role !== 'student') throw new ctx.HttpError(403, 'students_only');
      const x = S().get(r.params.id);
      if (!x || x.cancelledAt) throw new ctx.HttpError(404, 'slot_not_found');
      if (x.startsAt < Date.now()) throw new ctx.HttpError(409, 'slot_already_started');
      const b = ctx.validate(r.body, { note: 'str:0..300?' });
      const have = B().find(q => q.slotId === x.id && q.userId === r.user.id && q.status === 'booked');
      if (have) return { slot: view(x, r.user.id), already: true };
      if (live(x.id).length >= x.capacity) throw new ctx.HttpError(409, 'slot_full');
      const week = B().where(
        q => q.userId === r.user.id && q.status === 'booked' && S().get(q.slotId)?.startsAt > Date.now(),
      ).length;
      if (week >= 3) throw new ctx.HttpError(409, 'three_open_bookings_at_most');
      B().insert({
        slotId: x.id,
        userId: r.user.id,
        note: b.note || '',
        status: 'booked',
        createdAt: Date.now(),
      });
      ctx.notify?.(x.trainerId, {
        kind: 'office_hours.booked',
        text: `${ctx.kit.userName(r.user.id)} booked ${new Date(x.startsAt).toISOString()}`,
      });
      return { slot: view(x, r.user.id) };
    });
    ctx.route('DELETE', '/api/v1/l7/office-hours/:id/book', { need: 'any' }, r => {
      const b = B().find(q => q.slotId === r.params.id && q.userId === r.user.id && q.status === 'booked');
      if (!b) throw new ctx.HttpError(404, 'no_booking');
      B().update(b.id, { status: 'cancelled', cancelledAt: Date.now() });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/l7/office-hours/:id/bookings', { need: 'trainer' }, r => {
      const x = own(r);
      return {
        slot: view(x, r.user.id),
        bookings: live(x.id).map(b => ({
          userId: b.userId,
          name: ctx.kit.userName(b.userId),
          note: b.note,
          attended: b.attended ?? null,
        })),
      };
    });
    ctx.route('POST', '/api/v1/l7/office-hours/:id/bookings/:uid/attended', { need: 'trainer' }, r => {
      const x = own(r);
      const b = ctx.validate(r.body, { attended: 'bool' });
      if (x.startsAt > Date.now()) throw new ctx.HttpError(409, 'slot_not_started');
      const q = live(x.id).find(y => y.userId === r.params.uid);
      if (!q) throw new ctx.HttpError(404, 'no_booking');
      B().update(q.id, { attended: b.attended });
      return { attended: b.attended };
    });
    ctx.route('DELETE', '/api/v1/l7/office-hours/:id', { need: 'trainer' }, r => {
      const x = own(r);
      S().update(x.id, { cancelledAt: Date.now() });
      for (const b of live(x.id)) {
        B().update(b.id, { status: 'cancelled', cancelledAt: Date.now(), byTrainer: true });
        ctx.notify?.(b.userId, {
          kind: 'office_hours.cancelled',
          text: `Office hour on ${new Date(x.startsAt).toISOString()} was cancelled`,
        });
      }
      return { ok: true };
    });
  },
};
