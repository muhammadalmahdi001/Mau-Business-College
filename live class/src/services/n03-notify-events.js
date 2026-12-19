export default {
  id: 'notify-events',
  order: 59,
  codes: {
    'LC-345': ['B', 'Participants notified when a class is scheduled'],
    'LC-347': ['B', 'Notified on reschedule'],
    'LC-348': ['B', 'Notified on cancellation'],
    'LC-349': ['B', 'Notified when trainer starts class'],
    'LC-350': ['B', 'Waiting participants notified of admission decisions'],
    'LC-351': ['B', 'Recording status change notifications'],
    'LC-352': ['B', 'Staff alerted to recording failures'],
    'LC-346': ['B', 'Configurable pre-class reminders (admin reminderMin)'],
  },
  init(ctx) {
    const aud = s => {
      const c = ctx.db.t('classes').get(s.classId);
      return [ctx.audienceOf(s, c), c];
    };
    const vars = (s, c, x = {}) => ({ title: c.title, ...x });
    ctx.bus.on('class.created', ({ session }) => {
      const [a, c] = aud(session);
      ctx.notify(a, {
        type: 'session.scheduled',
        sessionId: session.id,
        vars: vars(session, c),
        dedupeKey: 'sch:' + session.id,
      });
    });
    ctx.bus.on('session.rescheduled', ({ session }) => {
      const [a, c] = aud(session);
      ctx.notify(a, {
        type: 'session.rescheduled',
        sessionId: session.id,
        vars: vars(session, c),
        dedupeKey: 'rs:' + session.id + ':' + session.plannedStart,
      });
    });
    ctx.bus.on('session.state', ({ session, to }) => {
      const [a, c] = aud(session);
      if (to === 'cancelled')
        ctx.notify(a, {
          type: 'session.cancelled',
          sessionId: session.id,
          vars: vars(session, c),
          dedupeKey: 'cx:' + session.id,
        });
      if (to === 'live')
        ctx.notify(a, {
          type: 'session.started',
          sessionId: session.id,
          vars: vars(session, c),
          dedupeKey: 'st:' + session.id,
        });
    });
    ctx.bus.on('admission.decision', ({ session, userId, decision, reason }) =>
      ctx.notify([userId], {
        type: decision === 'rejected' ? 'admission.rejected' : 'admission.admitted',
        title: 'Admission ' + decision,
        body: reason || 'You have been admitted to the class.',
        sessionId: session.id,
        dedupeKey: 'adm:' + session.id + userId + decision,
      }),
    );
    ctx.bus.on('recording.state', ({ recording, state }) => {
      const s = ctx.db.t('sessions').get(recording.sessionId),
        c = ctx.db.t('classes').get(s.classId);
      const staff = [s.substituteLeadId || c.leadId, ...c.coIds];
      if (state === 'failed')
        ctx.notify(
          [
            ...staff,
            ...ctx.db
              .t('users')
              .where(u => u.role === 'admin')
              .map(u => u.id),
          ],
          {
            type: 'recording.failed',
            title: 'Recording failed',
            body: `Recording for ${c.title} failed or was interrupted.`,
            sessionId: s.id,
            dedupeKey: 'rf:' + recording.id,
          },
        );
      else if (state === 'recording')
        ctx.notify(
          ctx.audienceOf(s, c).filter(u => !staff.includes(u)),
          {
            type: 'recording.started',
            title: 'Recording started',
            body: `${c.title} is being recorded.`,
            sessionId: s.id,
            dedupeKey: 'rs:' + recording.id,
          },
        );
    });
    const t = setInterval(() => {
      const now = Date.now();
      for (const s of ctx.db.t('sessions').where(s => s.status === 'scheduled' || s.status === 'open'))
        for (const min of ctx.sysconf.reminderMin) {
          if (now >= s.plannedStart - min * 60000 && now < s.plannedStart) {
            const [a, c] = aud(s);
            ctx.notify(a, {
              type: 'session.reminder',
              sessionId: s.id,
              vars: vars(s, c, { minutes: min }),
              dedupeKey: `rem:${s.id}:${s.plannedStart}:${min}`,
            });
          }
        }
    }, 20000);
    t.unref();
    ctx.timers.push(t);
  },
};
