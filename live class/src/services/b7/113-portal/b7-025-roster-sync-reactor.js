// B7-025: when the portal’s roster for a cohort changes, upcoming classes are updated: de-enrolled students lose their seats and newly enrolled students are told what is coming.
import { autoSvc, b7t, DAY_MS } from '../../../lib/b7.js';
export default autoSvc({
  id: 'roster-sync-reactor',
  code: 'B7-025',
  closes: { 'LC-514': ['P', 'Enrolment changes propagate to upcoming classes automatically'] },
  group: 'portal7',
  order: 832,
  name: 'Roster sync reactor: de-enrolled students removed from upcoming classes, new students told what is next',
  who: ['trainer', 'admin'],
  summary:
    'Each run compares every cohort’s current portal roster with the one stored last time. Removed students lose waiting or reserved seats in classes that have not ended and the lead is notified; added students receive the date of their next class. The first run only stores the roster.',
  def: { horizonDays: 14 },
  labels: { horizonDays: 'Look ahead (days)' },
  ranges: { horizonDays: '1..120' },
  everyMs: 600000,
  rows: 'log',
  cols: [
    { key: 'at', label: 'When', fmt: 'time' },
    { key: 'cohortId', label: 'Cohort' },
    { key: 'added', label: 'Added' },
    { key: 'removed', label: 'Removed' },
    { key: 'seatsFreed', label: 'Seats freed' },
  ],
  init(ctx) {
    ctx.b7 = ctx.b7 || {};
    ctx.b7.rosterSync = cohortId => sync(ctx, cohortId, 14);
  },
  run(ctx, cfg) {
    let out = { cohorts: 0, added: 0, removed: 0 };
    for (const c of ctx.portal.cohortIds()) {
      const r = sync(ctx, c, cfg.horizonDays);
      out.cohorts++;
      out.added += r.added;
      out.removed += r.removed;
    }
    return out;
  },
  extra: ctx => ({
    log: b7t(ctx)('roster_log')
      .all()
      .sort((a, b) => b.at - a.at)
      .slice(0, 50),
  }),
});
function sync(ctx, cohortId, horizonDays) {
  const S = b7t(ctx)('roster_snap'),
    L = b7t(ctx)('roster_log');
  const ids = [...(ctx.portal.cohortMembers(cohortId) || [])].sort();
  const prev = S.get('snap:' + cohortId);
  if (!prev) {
    S.insert({ id: 'snap:' + cohortId, ids });
    return { added: 0, removed: 0, first: true };
  }
  const added = ids.filter(x => !prev.ids.includes(x)),
    removed = prev.ids.filter(x => !ids.includes(x));
  S.update(prev.id, { ids });
  if (!added.length && !removed.length) return { added: 0, removed: 0 };
  const now = Date.now();
  const upcoming = ctx.db
    .t('sessions')
    .where(
      s =>
        !['ended', 'cancelled', 'archived', 'draft'].includes(s.status) &&
        s.plannedStart < now + horizonDays * DAY_MS &&
        ctx.db.t('classes').get(s.classId)?.cohortId === cohortId,
    )
    .sort((a, b) => a.plannedStart - b.plannedStart);
  let freed = 0;
  for (const ext of removed) {
    const u = ctx.db.t('users').find(x => x.externalId === ext);
    if (!u) continue;
    for (const s of upcoming)
      for (const m of ctx.db
        .t('memberships')
        .where(
          m =>
            m.sessionId === s.id &&
            m.userId === u.id &&
            ['waiting', 'active', 'disconnected', 'suspended'].includes(m.state),
        )) {
        ctx.seats.setState(m, 'removed', { actor: 'system', reason: 'deenrolled' });
        freed++;
      }
  }
  for (const ext of added) {
    const u = ctx.identity.ensure(ext);
    const next = upcoming.find(s => ['scheduled', 'open'].includes(s.status) && s.plannedStart > now);
    if (u && next)
      ctx.notify([u.id], {
        type: 'roster.added',
        sessionId: next.id,
        title: 'You are enrolled',
        body: `Your next class is ${ctx.db.t('classes').get(next.classId)?.title} on ${new Date(next.plannedStart + 3 * 3600000).toISOString().slice(0, 16).replace('T', ' ')} (Nairobi).`,
        dedupeKey: 'rosteradd:' + cohortId + ':' + ext,
      });
  }
  if (removed.length) {
    const leads = [...new Set(upcoming.map(s => ctx.kit.leadIdOf(s)))].filter(Boolean);
    ctx.notify(leads, {
      type: 'roster.removed',
      title: 'Roster change',
      body: `${removed.length} student(s) left cohort ${cohortId}; their seats in upcoming classes were released.`,
      dedupeKey: 'rosterrem:' + cohortId + ':' + removed.join(',').length + ':' + now,
    });
  }
  L.insert({ at: now, cohortId, added: added.length, removed: removed.length, seatsFreed: freed });
  return { added: added.length, removed: removed.length, seatsFreed: freed };
}
