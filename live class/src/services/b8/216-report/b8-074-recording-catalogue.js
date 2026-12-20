// B8-074: index of recordings per class (duration, size, state) and the held classes that have none.
import { rpt, round } from '../../../lib/b8.js';
export default rpt({
  id: 'recording-catalogue',
  code: 'B8-074',
  group: 'report8',
  order: 1504,
  path: '/api/v1/b8/reports/recordings',
  name: 'Recording catalogue: what exists per class and which held classes have no recording',
  summary:
    'One row per ended class of a cohort: recording state, duration, size in MB and replay views, with “none” where a held class has no usable recording. Totals count classes, covered classes and storage. Disposed recordings stay listed as disposed so the gap is explained.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'date', label: 'Date' },
    { key: 'state', label: 'Recording' },
    { key: 'minutes', label: 'Minutes' },
    { key: 'mb', label: 'MB' },
    { key: 'views', label: 'Views' },
  ],
  run(ctx, r) {
    const cid = String(r.query.cohortId || '');
    if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
    ctx.kit.needCohort(r, cid);
    const ok = ['complete', 'ready', 'finalized', 'incomplete'];
    const rows = [];
    let covered = 0,
      bytes = 0,
      held = 0;
    for (const s of ctx.kit.endedSessions({ cohortId: cid })) {
      held++;
      const rs = ctx.db.t('recordings').where(x => x.sessionId === s.id);
      const best = rs.find(x => ok.includes(x.state)) || rs[0];
      if (best && ok.includes(best.state)) {
        covered++;
        bytes += best.bytes || 0;
      }
      rows.push({
        sessionId: s.id,
        title: ctx.kit.cls(s).title,
        date: ctx.kit.tz.dayKey(s.actualStart || s.plannedStart),
        state: best ? best.state : 'none',
        minutes: best?.durationMs ? round(best.durationMs / 60000, 1) : null,
        mb: best?.bytes ? round(best.bytes / 1048576, 2) : null,
        views: ctx.db.t('recording_views')?.count?.(v => v.sessionId === s.id) ?? 0,
      });
    }
    return {
      rows,
      held,
      covered,
      storageMb: round(bytes / 1048576, 2),
      summary: `${covered} of ${held} held class(es) have a recording.`,
    };
  },
});
