// B9-120: per published class file, who opened it and who has not (LC-437).
import { rpt, mine, endedOf, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'material-access-report',
  code: 'B9-120',
  group: 'cap9',
  order: 2120,
  closes: { 'LC-437': ['B', 'Per-file open and not-opened report from the access log'] },
  path: '/api/v1/b9/cap/material-access',
  name: 'Material access report: who opened each file and who never did',
  summary:
    'For every published file of a class in the look-back window: how many of the roster opened it, the share, the first not-opened names (up to five) and the last time anyone opened it. Needs the access log that every download writes, so “never opened” is a fact and not a guess.',
  fields: [{ name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 45, optional: true }],
  cols: [
    { key: 'title', label: 'File' },
    { key: 'class', label: 'Class' },
    { key: 'opened', label: 'Opened' },
    { key: 'roster', label: 'Roster' },
    { key: 'openedPct', label: 'Opened (%)' },
    { key: 'notOpened', label: 'Not opened (first 5)' },
    { key: 'last', label: 'Last open', fmt: 'time' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.sinceDays, 45, 1, 730) * 86400000;
    const rows = [];
    const ss = ctx.db
      .t('sessions')
      .where(
        s =>
          (s.actualStart || s.plannedStart) >= since &&
          ctx.kit.cls(s) &&
          !ctx.kit.cls(s).drill &&
          mine(ctx, r, s),
      );
    for (const s of ss) {
      const roster = ctx.kit.rosterOf(s).filter(u => ctx.kit.user(u)?.role === 'student');
      for (const m of ctx.db.t('materials').where(m => m.sessionId === s.id && m.status === 'published')) {
        const acc = ctx.db.t('material_access').where(a => a.materialId === m.id);
        const seen = new Set(acc.map(a => a.userId));
        const missing = roster.filter(u => !seen.has(u));
        const opened = roster.length - missing.length;
        rows.push({
          title: m.title,
          class: ctx.kit.cls(s).title,
          opened,
          roster: roster.length,
          openedPct: roster.length ? Math.round((1000 * opened) / roster.length) / 10 : null,
          notOpened: missing
            .slice(0, 5)
            .map(u => ctx.kit.userName(u))
            .join(', '),
          last: acc.length ? Math.max(...acc.map(a => a.ts)) : null,
        });
      }
    }
    rows.sort((a, b) => (a.openedPct ?? 101) - (b.openedPct ?? 101));
    return {
      rows,
      summary: `${rows.length} file(s); ${rows.filter(x => x.openedPct === 0).length} never opened.`,
    };
  },
});
