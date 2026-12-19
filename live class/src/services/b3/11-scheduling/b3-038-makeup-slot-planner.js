// B3-038: proposes make-up class slots for the students who missed a session, ranked by how many of them (and the trainer) are actually free.
export default {
  id: 'makeup-slot-planner',
  order: 127,
  group: 'scheduling',
  codes: {
    'B3-038': ['B', 'Make-up slot planner: slots ranked by number of absent students and trainer free'],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Make-up slot planner',
    summary:
      'Takes the absent students of an ended class and scores candidate slots (from the free-slot engine) by how many of them have no other class then. Trainer must be free; student names are not shown.',
    actions: [
      {
        id: 'run',
        label: 'Plan make-up',
        method: 'GET',
        path: '/api/v1/b3/sched/makeup',
        fields: [
          { name: 'sessionId', label: 'Missed class', ref: 'sessions' },
          { name: 'days', label: 'Days ahead', type: 'number', default: 10 },
        ],
        render: {
          type: 'table',
          rows: 'slots',
          cols: [
            { key: 'start', label: 'Start', fmt: 'time' },
            { key: 'free', label: 'Absent students free' },
            { key: 'of', label: 'of' },
            { key: 'pct', label: '%', fmt: 'pct' },
          ],
        },
        note: 'text',
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/b3/sched/makeup', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { sessionId: 'str:1..64', days: 'int:1..60?' });
      const s = ctx.kit.session(b.sessionId);
      ctx.kit.need(ctx.kit.mineOrAdmin(r, s), 403, 'staff_only');
      ctx.kit.need(s.status === 'ended', 409, 'class_not_ended');
      const cls = ctx.kit.cls(s);
      const absent = ctx.kit
        .attendanceOf(s.id)
        .filter(a => ctx.kit.statusOf(a) === 'absent')
        .map(a => ctx.kit.user(a.userId)?.externalId)
        .filter(Boolean);
      if (!absent.length) return { slots: [], text: 'No absent students.' };
      const busy = (ext, st, en) =>
        ctx.kit.sessionsWhere(
          (x, c) =>
            !['cancelled', 'archived'].includes(x.status) &&
            x.plannedStart < en &&
            st < x.plannedEnd &&
            ctx.portal.cohortMembers(c.cohortId).includes(ext),
        ).length > 0;
      const lead = ctx.kit.leadIdOf(s);
      const cands = ctx.b3.slots.find({
        cohortId: null,
        leadId: lead,
        coIds: [],
        roomId: cls.roomId,
        durationMin: Math.round((s.plannedEnd - s.plannedStart) / 60000),
        days: b.days || 10,
        limit: 200,
        gapMin: 10,
      });
      const rows = cands.map(c => {
        const free = absent.filter(e => !busy(e, c.start, c.end)).length;
        return { start: c.start, free, of: absent.length, pct: Math.round((100 * free) / absent.length) };
      });
      return {
        slots: rows.sort((x, y) => y.free - x.free || x.start - y.start).slice(0, 8),
        text: `${absent.length} absent student(s). Student clash checks use cohort timetables only (individual electives are not modelled).`,
      };
    });
  },
};
