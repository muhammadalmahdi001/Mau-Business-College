// B6-078: changes the time of day, length or title of one class and every later scheduled class in its series, checking clashes class by class.
import { svc, act, kv, F } from '../../../lib/b6.js';
export default svc({
  id: 'series-edit-propagation',
  code: 'B6-078',
  group: 'sched6',
  order: 731,
  who: ['trainer', 'admin'],
  name: 'Series edit: apply a time-of-day or length change to all later classes in the series',
  closes: { 'LC-027': ['B', 'Editing a series changes future occurrences with per-class clash checks'] },
  summary:
    'Pick the class to start from. “Shift minutes” moves it and every later scheduled class of the same class series by that many minutes (same day); “Length” changes their duration. A class that would clash is left unchanged and listed. Started or ended classes are never touched.',
  actions: [
    act('apply', 'Apply to series', 'POST', '/api/v1/sessions/:sid/b6/series-edit', kv(), {
      fields: [
        F.num('shiftMin', 'Shift (minutes, + later, − earlier)', 0),
        F.num('lengthMin', 'New length (minutes)'),
        F.bool('dryRun', true),
      ],
    }),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/b6/series-edit', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, {
        shiftMin: 'int:-720..720?',
        lengthMin: 'int:5..600?',
        dryRun: 'bool?',
      });
      if (!b.shiftMin && !b.lengthMin) throw new ctx.HttpError(400, 'nothing_to_change');
      const s0 = r.session;
      const c = ctx.db.t('classes').get(s0.classId);
      const list = ctx.db
        .t('sessions')
        .where(s => s.classId === s0.classId && s.seq >= s0.seq && s.status === 'scheduled')
        .sort((a, z) => a.seq - z.seq);
      const changed = [],
        blocked = [];
      for (const s of list) {
        const start = s.plannedStart + (b.shiftMin || 0) * 60000;
        const end = b.lengthMin ? start + b.lengthMin * 60000 : s.plannedEnd + (b.shiftMin || 0) * 60000;
        if (start < Date.now()) {
          blocked.push({ id: s.id, seq: s.seq, why: 'would_start_in_the_past' });
          continue;
        }
        const cf = ctx.conflicts
          .find({
            leadId: s.substituteLeadId || c.leadId,
            coIds: c.coIds,
            cohortId: c.cohortId,
            roomId: c.roomId,
            start,
            end,
          })
          .filter(x => x.sessionId !== s.id && x.id !== s.id);
        if (cf.length) {
          blocked.push({ id: s.id, seq: s.seq, why: 'conflict' });
          continue;
        }
        changed.push({ id: s.id, seq: s.seq, from: s.plannedStart, to: start });
        if (!b.dryRun) ctx.db.t('sessions').update(s.id, { plannedStart: start, plannedEnd: end });
      }
      if (!b.dryRun) {
        ctx.log.audit(
          r,
          'b6.series.edited',
          {
            shiftMin: b.shiftMin || 0,
            lengthMin: b.lengthMin || null,
            changed: changed.length,
            blocked: blocked.length,
          },
          s0.id,
        );
        for (const x of changed) ctx.kit.notifySession?.(x.id, 'Class time changed');
      }
      return { dryRun: b.dryRun !== false, changed, blocked };
    });
  },
});
