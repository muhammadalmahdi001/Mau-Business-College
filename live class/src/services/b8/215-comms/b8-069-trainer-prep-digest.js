// B8-069: the evening before, each trainer gets tomorrow’s classes with roster size, expected absentees, draft files and open requests.
import { multi, sget, act, lp, round } from '../../../lib/b8.js';
export const prep = (ctx, trainerId, now) => {
  const t = lp(now),
    tomorrow = lp(now + 86400000).key;
  const list = ctx.kit
    .sessionsWhere(
      (s, c) =>
        ['scheduled', 'open'].includes(s.status) &&
        ctx.kit.leadIdOf(s) === trainerId &&
        lp(s.plannedStart).key === tomorrow,
    )
    .sort((a, b) => a.plannedStart - b.plannedStart);
  return list.map(s => {
    const c = ctx.kit.cls(s),
      roster = ctx.kit.rosterOf(s).filter(u => ctx.kit.user(u)?.role === 'student').length;
    const past = ctx.kit.endedSessions({ cohortId: c.cohortId }).filter(p => p.classId === c.id);
    let a = 0,
      n = 0;
    for (const p of past)
      for (const x of ctx.kit.attendanceOf(p.id)) {
        const st = ctx.kit.statusOf(x);
        if (ctx.kit.ATTENDED.includes(st)) {
          a++;
          n++;
        } else if (st === 'absent') n++;
      }
    const absRate = n ? 1 - a / n : null;
    const sids = ctx.db
      .t('sessions')
      .where(x => x.classId === c.id)
      .map(x => x.id);
    return {
      sessionId: s.id,
      title: c.title,
      start: s.plannedStart,
      roster,
      expectedAbsent: absRate === null ? null : round(roster * absRate, 1),
      draftFiles: ctx.db.t('materials').count(m => m.sessionId === s.id && m.status !== 'published'),
      openRequests:
        ctx.db.t('att_corrections').count(x => x.status === 'pending' && sids.includes(x.sessionId)) +
        ctx.db.t('disputes').count(x => x.status === 'open' && sids.includes(x.sessionId)),
    };
  });
};
export default multi({
  id: 'trainer-prep-digest',
  code: 'B8-069',
  group: 'comms8',
  order: 1413,
  name: 'Trainer prep digest: tomorrow’s classes with what needs attention',
  summary:
    'From 18:00 (Nairobi) each lead trainer with classes tomorrow gets one message per day: for each class the roster size, expected absentees (roster × the class’s past absence rate), files still in draft and open attendance requests. Trainers can open it any time.',
  actions: [
    sget(
      'Tomorrow',
      '/api/v1/b8/comms/prep-digest',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'title', label: 'Class' },
          { key: 'start', label: 'Starts', fmt: 'time' },
          { key: 'roster', label: 'Roster' },
          { key: 'expectedAbsent', label: 'Expected absent' },
          { key: 'draftFiles', label: 'Draft files' },
          { key: 'openRequests', label: 'Open requests' },
        ],
      },
      { auto: true, who: ['trainer'] },
    ),
    act(
      'send',
      'Send now',
      'POST',
      '/api/v1/b8/comms/prep-digest/send',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [] },
    ),
  ],
  routes(ctx) {
    const send = (now, force) => {
      if (!force && lp(now).hh < 18) return { sent: 0, reason: 'before 18:00' };
      let sent = 0;
      for (const u of ctx.db.t('users').where(u => u.role === 'trainer' && u.active)) {
        const rows = prep(ctx, u.id, now);
        if (!rows.length) continue;
        sent += ctx.notify([u.id], {
          type: 'trainer.prep',
          title: `Tomorrow: ${rows.length} class(es)`,
          body: rows
            .map(
              x =>
                `${x.title}: ${x.roster} students, ~${x.expectedAbsent ?? '?'} absent, ${x.draftFiles} draft file(s), ${x.openRequests} open request(s)`,
            )
            .join('; '),
          dedupeKey: 'b8prep:' + u.id + ':' + lp(now).key,
        }).length;
      }
      return { sent };
    };
    ctx.kit.every('trainer-prep-digest', 1800000, async () => send(Date.now(), false), {
      title: 'Trainer prep digest',
    });
    ctx.route('GET', '/api/v1/b8/comms/prep-digest', { need: 'any', roles: ['trainer', 'admin'] }, r => ({
      rows: prep(
        ctx,
        r.user.role === 'admin' && r.query.trainerId ? r.query.trainerId : r.user.id,
        Number(r.query.asOf) || Date.now(),
      ),
    }));
    ctx.route('POST', '/api/v1/b8/comms/prep-digest/send', { need: 'admin' }, r => ({
      result: send(Number(r.body?.asOf) || Date.now(), true),
    }));
  },
});
