// B7-049: a weekly class that is about to run out of scheduled sessions gets the next ones created, skipping holidays and clashes.
import { autoSvc, b7t, DAY_MS, nairobi } from '../../../lib/b7.js';
export default autoSvc({
  id: 'series-auto-extender',
  code: 'B7-049',
  group: 'trainer7',
  order: 870,
  name: 'Series auto-extender: weekly classes topped up so the timetable never runs dry',
  who: ['trainer', 'admin'],
  summary:
    'A class qualifies when its last three non-cancelled sessions are exactly 7 days apart at the same time of day, it has fewer than the minimum future sessions, and it is not switched off. The next weekly dates are created up to the target count, skipping public holidays and any date where the trainer, room or cohort is already booked. The lead is told what was added and what was skipped.',
  def: { minFuture: 2, targetFuture: 4, maxPerRun: 4 },
  labels: {
    minFuture: 'Extend when fewer future classes than',
    targetFuture: 'Keep this many ahead',
    maxPerRun: 'Max created per class per run',
  },
  ranges: { minFuture: '1..12', targetFuture: '2..20', maxPerRun: '1..10' },
  everyMs: 3600000,
  rows: 'log',
  cols: [
    { key: 'at', label: 'When', fmt: 'time' },
    { key: 'title', label: 'Class' },
    { key: 'created', label: 'Created' },
    { key: 'skipped', label: 'Skipped' },
  ],
  run(ctx, cfg) {
    const L = b7t(ctx)('extender_log');
    const now = Date.now();
    let made = 0;
    const hol = new Set();
    for (const y of [new Date().getUTCFullYear(), new Date().getUTCFullYear() + 1])
      for (const h of ctx.b3?.holidays?.list(y) || []) hol.add(h.date);
    for (const c of ctx.db.t('classes').where(c => !c.drill && !c.noAutoExtend)) {
      const all = ctx.db
        .t('sessions')
        .where(s => s.classId === c.id && !['cancelled', 'draft'].includes(s.status))
        .sort((a, b) => a.plannedStart - b.plannedStart);
      if (all.length < 3) continue;
      const last3 = all.slice(-3);
      const g1 = last3[1].plannedStart - last3[0].plannedStart,
        g2 = last3[2].plannedStart - last3[1].plannedStart;
      if (g1 !== 7 * DAY_MS || g2 !== 7 * DAY_MS) continue;
      const future = all.filter(s => s.plannedStart > now && ['scheduled', 'open'].includes(s.status)).length;
      if (future >= cfg.minFuture) continue;
      const last = last3[2];
      const len = last.plannedEnd - last.plannedStart;
      let seq = ctx.db.t('sessions').count(s => s.classId === c.id);
      let t = last.plannedStart,
        created = 0,
        skipped = 0,
        guard = 0;
      while (future + created < cfg.targetFuture && created < cfg.maxPerRun && guard++ < 20) {
        t += 7 * DAY_MS;
        const date = nairobi(t).toISOString().slice(0, 10);
        if (hol.has(date)) {
          skipped++;
          continue;
        }
        if (
          ctx.conflicts.find({
            leadId: c.leadId,
            coIds: c.coIds,
            cohortId: c.cohortId,
            roomId: c.roomId,
            start: t,
            end: t + len,
          }).length
        ) {
          skipped++;
          continue;
        }
        ctx.db.t('sessions').insert({
          classId: c.id,
          seq: ++seq,
          plannedStart: t,
          plannedEnd: t + len,
          actualStart: null,
          actualEnd: null,
          status: 'scheduled',
          substituteLeadId: null,
          autoExtended: true,
        });
        created++;
      }
      if (created || skipped) {
        L.insert({ at: now, classId: c.id, title: c.title, created, skipped });
        made += created;
        if (created) {
          ctx.audit.append({ type: 'b7.series.extended', targetId: c.id, payload: { created, skipped } });
          ctx.notify([c.leadId], {
            type: 'series.extended',
            title: 'Timetable extended',
            body: `${c.title}: ${created} weekly class(es) added${skipped ? `, ${skipped} date(s) skipped (holiday or clash)` : ''}.`,
            dedupeKey: 'b7ext:' + c.id + ':' + seq,
          });
        }
      }
    }
    for (const x of L.all()
      .sort((a, b) => b.at - a.at)
      .slice(300))
      L.remove(x.id);
    return { created: made };
  },
  extra: ctx => ({
    log: b7t(ctx)('extender_log')
      .all()
      .sort((a, b) => b.at - a.at)
      .slice(0, 50),
  }),
});
