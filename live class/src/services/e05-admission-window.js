export default {
  id: 'admission-window',
  order: 16,
  codes: {
    'LC-030': ['B', 'Admission opening/closing times'],
    'LC-031': ['B', 'Early-join minutes (students, staff)'],
    'LC-032': ['B', 'Late-join policy: allow | until_minutes | block'],
    'LC-050': ['B', 'Configurable grace periods (join/attendance)'],
  },
  init(ctx) {
    ctx.window = {
      check(session, cls, relation, now = Date.now()) {
        const p = cls.policy,
          staff = ['lead', 'co', 'admin', 'assessor'].includes(relation);
        if (['cancelled', 'ended', 'archived', 'draft'].includes(session.status))
          return { ok: false, reason: 'session_' + session.status };
        const early = (staff ? (p.staffEarlyMin ?? 30) : (p.earlyMin ?? 10)) * 60000;
        const opensAt = session.plannedStart - early;
        if (now < opensAt) return { ok: false, reason: 'not_open_yet', opensAt };
        if (staff || relation === 'observer') return { ok: true, opensAt };
        if (session.status === 'scheduled') return { ok: false, reason: 'not_open_yet', opensAt };
        const mode = p.lateJoin || 'until_minutes';
        const closesAt =
          mode === 'allow'
            ? session.plannedEnd
            : mode === 'block'
              ? session.plannedStart
              : session.plannedStart + (p.lateMin ?? 15) * 60000;
        if (session.status === 'scheduled' && now > session.plannedEnd)
          return { ok: false, reason: 'session_missed' };
        if (now > closesAt && session.status !== 'scheduled')
          return { ok: false, reason: 'admission_closed', closesAt, opensAt };
        return { ok: true, opensAt, closesAt };
      },
    };
  },
};
