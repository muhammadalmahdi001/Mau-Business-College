export default {
  id: 'auto-scheduler',
  order: 70,
  codes: {
    'LC-034': ['B', 'Automatic opening and automatic closure of classes (autoClose policy + max duration)'],
  },
  init(ctx) {
    const sweep = () => {
      const now = Date.now();
      for (const s of ctx.db.t('sessions').all()) {
        const cls = ctx.db.t('classes').get(s.classId);
        if (!cls) continue;
        const p = cls.policy;
        if (s.status === 'scheduled' && now >= s.plannedStart - p.earlyMin * 60000 && now < s.plannedEnd)
          ctx.sm.transition(s, 'open', { reason: 'auto_open' });
        else if (s.status === 'open' && p.autoStart && now >= s.plannedStart && ctx.seats.occupied(s.id)) {
          ctx.sm.transition(s, 'live', { reason: 'auto_start' });
          ctx.rt.publish(s.id, 'session.state', { status: 'live' });
        } else if (['open', 'live', 'paused'].includes(s.status) && p.autoClose) {
          const over = now > s.plannedEnd + p.autoCloseMin * 60000;
          const maxed = s.actualStart && now > s.actualStart + p.maxDurationMin * 60000;
          if (over || maxed) {
            ctx.sm.transition(s, 'ended', { reason: maxed ? 'auto_max_duration' : 'auto_close' });
          }
        } else if (s.status === 'scheduled' && now > s.plannedEnd + p.autoCloseMin * 60000)
          ctx.sm.transition(s, 'cancelled', { reason: 'auto_missed' });
      }
    };
    ctx.autoSweep = sweep;
    const t = setInterval(sweep, 5000);
    t.unref();
    ctx.timers.push(t);
  },
};
