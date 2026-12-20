const DEFAULT_POLICY = {
  maxParticipants: 21,
  earlyMin: 10,
  staffEarlyMin: 30,
  lateJoin: 'until_minutes',
  lateMin: 15,
  graceMin: 5,
  waitingRoom: 'late_only',
  devicePolicy: 'single_replace',
  autoClose: true,
  autoCloseMin: 15,
  autoStart: false,
  reconnectGraceSec: 90,
  recording: 'optional',
  chat: 'all',
  minDurationMin: 5,
  maxDurationMin: 240,
  audioOnlyAllowed: true,
  lowBandwidth: false,
  retentionDays: 365,
  reentry: 'staff_approval',
  replayDays: 90,
  downloadAllowed: false,
  privateChat: true,
  mediaTier: 'interactive',
  streamId: '',
};
export default {
  id: 'class-create',
  order: 20,
  codes: {
    'LC-021': ['B', 'Create a live class (+ first session)'],
    'LC-023': ['B', 'Title, description, course, unit, cohort, learning outcomes'],
    'LC-041': ['B', 'Unique class and session identifiers'],
    'LC-042': ['B', 'Scheduled class and actual session stored as separate records'],
    'LC-024': [
      'B',
      'Lead trainer assignment (admin may assign; trainer defaults to self, portal assignment verified)',
    ],
  },
  init(ctx) {
    ctx.defaultPolicy = DEFAULT_POLICY;
    const sanitizePolicy = (p = {}) => {
      const out = { ...DEFAULT_POLICY };
      for (const [k, v] of Object.entries(p))
        if (k in DEFAULT_POLICY && typeof v === typeof DEFAULT_POLICY[k]) out[k] = v;
      out.maxParticipants = Math.max(1, Math.min(ctx.cfg.hardLimit, Math.floor(out.maxParticipants)));
      return ctx.largeClass
        ? ctx.largeClass.normalizePolicy({
            ...out,
            maxParticipants:
              p.mediaTier && p.mediaTier !== 'interactive' && Number.isFinite(+p.maxParticipants)
                ? Math.floor(+p.maxParticipants)
                : out.maxParticipants,
          })
        : out;
    };
    ctx.classes = {
      sanitizePolicy,
      create(user, input, o = {}) {
        const b = ctx.validate(input, {
          title: 'str:3..120',
          description: 'str:0..2000?',
          cohortId: 'str:1..40',
          courseId: 'str:1..40?',
          unitId: 'str:1..40?',
          outcomes: 'arr:..20?',
          tz: 'str:1..64?',
          roomId: 'str:1..40?',
          leadId: 'str:1..64?',
          policy: 'obj?',
          timetableRef: 'str:1..60?',
        });
        const startAt = input.startAt ?? (o.instant ? Date.now() : undefined),
          endAt = input.endAt;
        const policy = sanitizePolicy(b.policy);
        const c = ctx.cohorts.resolve(b.cohortId);
        if (b.courseId && b.courseId !== c.course)
          throw new ctx.HttpError(400, 'course_does_not_match_cohort');
        if (b.unitId && b.unitId !== c.unit) throw new ctx.HttpError(400, 'unit_does_not_match_cohort');
        const leadId = user.role === 'admin' && b.leadId ? b.leadId : user.id;
        const lead = ctx.db.t('users').get(leadId);
        if (!lead || lead.role !== 'trainer') throw new ctx.HttpError(400, 'lead_must_be_trainer');
        if (user.role !== 'admin' && !ctx.portal.trainerAssigned(lead.externalId, b.cohortId))
          throw new ctx.HttpError(403, 'trainer_not_assigned_to_cohort');
        const end = endAt ?? (o.instant ? Date.now() + policy.maxDurationMin * 60000 : undefined);
        if (startAt === undefined || end === undefined)
          throw new ctx.HttpError(400, 'startAt_and_endAt_required');
        const t = ctx.timeRules.normalize({ startAt, endAt: end, tz: b.tz || 'Africa/Nairobi', policy });
        const conflicts = ctx.conflicts.find({
          leadId,
          coIds: [],
          cohortId: b.cohortId,
          roomId: b.roomId,
          start: t.plannedStart,
          end: t.plannedEnd,
        });
        if (conflicts.length) throw new ctx.HttpError(409, 'schedule_conflict', { conflicts });
        const cls = ctx.db.t('classes').insert({
          title: b.title,
          description: b.description || '',
          cohortId: b.cohortId,
          courseId: c.course,
          unitId: c.unit,
          outcomes: b.outcomes || [],
          tz: t.tz,
          leadId,
          coIds: [],
          assessorIds: [],
          roomId: b.roomId || null,
          policy,
          timetableRef: b.timetableRef || null,
          createdBy: user.id,
        });
        const s = ctx.db.t('sessions').insert({
          classId: cls.id,
          seq: 1,
          plannedStart: t.plannedStart,
          plannedEnd: t.plannedEnd,
          actualStart: null,
          actualEnd: null,
          status: 'scheduled',
          substituteLeadId: null,
        });
        ctx.audit.append({
          type: 'class.created',
          sessionId: s.id,
          actorId: user.id,
          actorRole: user.role,
          targetId: cls.id,
          payload: { title: cls.title, cohortId: cls.cohortId },
        });
        if (o.instant) ctx.sm.transition(s, 'open', { actor: user.id, reason: 'instant_session' });
        ctx.bus.emit('class.created', { cls, session: s });
        return { class: cls, session: s };
      },
    };
    ctx.classOf = (r, cid, need = 'lead') => {
      const c = ctx.db.t('classes').get(cid);
      if (!c) throw new ctx.HttpError(404, 'class_not_found');
      const ok =
        r.user.role === 'admin' ||
        (need === 'lead' ? c.leadId === r.user.id : [c.leadId, ...c.coIds].includes(r.user.id));
      if (!ok) {
        ctx.audit.append({
          type: 'authz.denied',
          actorId: r.user.id,
          actorRole: r.user.role,
          payload: { path: r.path, need },
        });
        throw new ctx.HttpError(403, 'forbidden', { reason: need + '_only' });
      }
      return c;
    };
    ctx.route('POST', '/api/v1/classes', { need: 'trainer', status: 201 }, r =>
      ctx.classes.create(r.user, r.body),
    );
    ctx.route('GET', '/api/v1/classes/:cid', { need: 'any' }, r => {
      const c = ctx.db.t('classes').get(r.params.cid);
      if (!c) throw new ctx.HttpError(404, 'class_not_found');
      const mine = ctx.authz.resolve(
        r.user,
        ctx.db.t('sessions').find(s => s.classId === c.id),
        c,
      );
      if (!mine.allowed) throw new ctx.HttpError(403, 'forbidden', { reason: mine.reason });
      return { class: c, sessions: ctx.db.t('sessions').where(s => s.classId === c.id) };
    });
  },
};
