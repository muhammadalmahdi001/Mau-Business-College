// B3-037: before moving a class, shows exactly what the move would collide with and who would be affected — without changing anything.
export default {
  id: 'reschedule-impact-preview',
  order: 126,
  group: 'scheduling',
  codes: {
    'B3-037': [
      'B',
      'Reschedule impact preview: clashes, holidays, people notified, joined members, timetable confirmation — read-only',
    ],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Reschedule impact preview',
    summary:
      'Dry-run of a move: same clash checks as the real reschedule, plus holiday check, audience size, whether anyone already joined and whether the portal timetable reference would become stale.',
    actions: [
      {
        id: 'run',
        label: 'Preview move',
        method: 'GET',
        path: '/api/v1/b3/sched/impact',
        fields: [
          { name: 'sessionId', label: 'Class session', ref: 'sessions' },
          { name: 'newStart', label: 'New start', type: 'datetime' },
          { name: 'newEnd', label: 'New end (optional, keeps duration)', type: 'datetime', optional: true },
        ],
        render: { type: 'kv', path: 'summary', fmt: { ok: 'bool' } },
      },
      {
        id: 'cl',
        label: 'Clashes found',
        method: 'GET',
        path: '/api/v1/b3/sched/impact',
        fields: [
          { name: 'sessionId', label: 'Class session', ref: 'sessions' },
          { name: 'newStart', label: 'New start', type: 'datetime' },
        ],
        render: {
          type: 'table',
          rows: 'clashes',
          cols: [
            { key: 'kind', label: 'Kind' },
            { key: 'title', label: 'With' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/b3/sched/impact', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, {
        sessionId: 'str:1..64',
        newStart: 'int:0..99999999999999',
        newEnd: 'int:0..99999999999999?',
      });
      const s = ctx.kit.session(b.sessionId);
      ctx.kit.need(ctx.kit.mineOrAdmin(r, s), 403, 'staff_only');
      const cls = ctx.kit.cls(s);
      const end = b.newEnd ?? b.newStart + (s.plannedEnd - s.plannedStart);
      ctx.kit.need(
        end > b.newStart && ['draft', 'scheduled', 'open'].includes(s.status),
        409,
        'cannot_reschedule_in_this_state',
        { status: s.status },
      );
      const clashes = ctx.conflicts.find({
        leadId: ctx.kit.leadIdOf(s),
        coIds: cls.coIds,
        cohortId: cls.cohortId,
        roomId: cls.roomId,
        start: b.newStart,
        end,
        exclude: s.id,
      });
      const hol = ctx.b3.holidays?.isHoliday(b.newStart);
      const aud = ctx.audienceOf(s, cls).length,
        joined = ctx.seats.occupied(s.id);
      const mins = Math.round((end - b.newStart) / 60000);
      const warnings = [];
      if (hol) warnings.push('new date is a public holiday: ' + hol.name);
      if (ctx.portal.timetableConfirms(cls.timetableRef))
        warnings.push(
          'portal timetable reference ' +
            cls.timetableRef +
            ' will no longer match until the portal timetable is updated',
        );
      if (joined) warnings.push(joined + ' people already in the room');
      if (mins < cls.policy.minDurationMin || mins > cls.policy.maxDurationMin)
        warnings.push(
          `duration ${mins} min outside policy ${cls.policy.minDurationMin}-${cls.policy.maxDurationMin}`,
        );
      return {
        clashes: clashes.filter(c => c.kind !== 'holiday'),
        summary: {
          ok: !clashes.filter(c => c.kind !== 'holiday').length && !warnings.length,
          clashCount: clashes.length,
          peopleNotified: aud,
          alreadyInRoom: joined,
          durationMin: mins,
          warnings,
        },
      };
    });
  },
};
