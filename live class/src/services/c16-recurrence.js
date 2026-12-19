export default {
  id: 'class-recurrence',
  order: 28,
  codes: {
    'LC-027': [
      'P',
      'Recurring classes: daily/weekly occurrences with per-occurrence conflict skipping',
      'Fixed 24h arithmetic; no DST-aware recurrence (Africa/Nairobi has none)',
    ],
  },
  init(ctx) {
    ctx.route('POST', '/api/v1/classes/:cid/recurrence', { need: 'trainer' }, r => {
      const c = ctx.classOf(r, r.params.cid);
      const b = ctx.validate(r.body, {
        freq: 'enum:daily|weekly',
        interval: 'int:1..4?',
        count: 'int:1..30',
      });
      const base = ctx.db.t('sessions').find(s => s.classId === c.id && s.seq === 1);
      const step = (b.freq === 'daily' ? 1 : 7) * (b.interval || 1) * 86400000;
      const created = [],
        skipped = [];
      let seq = ctx.db.t('sessions').count(s => s.classId === c.id);
      for (let i = 1; i <= b.count; i++) {
        const start = base.plannedStart + i * step,
          end = base.plannedEnd + i * step;
        const conflicts = ctx.conflicts.find({
          leadId: c.leadId,
          coIds: c.coIds,
          cohortId: c.cohortId,
          roomId: c.roomId,
          start,
          end,
        });
        if (conflicts.length) {
          skipped.push({ start, conflicts });
          continue;
        }
        created.push(
          ctx.db.t('sessions').insert({
            classId: c.id,
            seq: ++seq,
            plannedStart: start,
            plannedEnd: end,
            actualStart: null,
            actualEnd: null,
            status: 'scheduled',
            substituteLeadId: null,
          }),
        );
      }
      ctx.audit.append({
        type: 'class.recurrence.generated',
        actorId: r.user.id,
        actorRole: r.user.role,
        targetId: c.id,
        payload: { created: created.length, skipped: skipped.length },
      });
      return { created, skipped };
    });
  },
};
