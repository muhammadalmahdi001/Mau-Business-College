export default {
  id: 'session-views',
  order: 19,
  codes: {
    'LC-048': ['B', 'Upcoming classes on authorised dashboards'],
    'LC-056': ['B', 'Class shown official only when portal timetable confirms its reference'],
    'LC-055': [
      'P',
      'Sessions link to portal timetable by reference',
      'Only simulated portal confirmation; no sync job',
    ],
  },
  init(ctx) {
    ctx.views = {
      session(s, cls, user, access) {
        const rel = access?.relation;
        const w = ctx.window.check(s, cls, rel || 'student');
        return {
          id: s.id,
          classId: cls.id,
          title: cls.title,
          cohortId: cls.cohortId,
          unitId: cls.unitId,
          plannedStart: s.plannedStart,
          plannedEnd: s.plannedEnd,
          durationMin: Math.round((s.plannedEnd - s.plannedStart) / 60000),
          status: s.status,
          tz: cls.tz,
          official: ctx.portal.timetableConfirms(cls.timetableRef),
          timetableRef: cls.timetableRef,
          relation: rel || null,
          join: w,
          recording: cls.policy.recording,
        };
      },
      forUser(user) {
        const sessions = ctx.db.t('sessions').all();
        const out = [];
        for (const s of sessions) {
          const cls = ctx.db.t('classes').get(s.classId);
          if (!cls) continue;
          const a = ctx.authz.resolve(user, s, cls);
          if (!a.allowed) continue;
          out.push(this.session(s, cls, user, a));
        }
        return out.sort((x, y) => x.plannedStart - y.plannedStart);
      },
    };
    ctx.route('GET', '/api/v1/dashboard/upcoming', { need: 'any' }, r => {
      const now = Date.now();
      const all = ctx.views.forUser(r.user);
      return {
        sessions: all.filter(
          s => s.plannedEnd > now && !['cancelled', 'archived', 'ended'].includes(s.status),
        ),
        generatedAt: now,
      };
    });
    ctx.route('POST', '/api/v1/classes/:cid/timetable-link', { need: 'trainer' }, r => {
      const c = ctx.classOf(r, r.params.cid);
      const b = ctx.validate(r.body, { ref: 'str:1..60' });
      ctx.db.t('classes').update(c.id, { timetableRef: b.ref });
      return { official: ctx.portal.timetableConfirms(b.ref) };
    });
  },
};
