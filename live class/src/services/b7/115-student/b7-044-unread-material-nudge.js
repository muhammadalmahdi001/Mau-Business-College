// B7-044: students who have not opened any published material for a class starting within a day are nudged once.
import { autoSvc, b7t, HOUR_MS } from '../../../lib/b7.js';
export default autoSvc({
  id: 'unread-material-nudge',
  code: 'B7-044',
  closes: { 'LC-473': ['P', 'Students who have not opened preparation materials are nudged'] },
  group: 'student7',
  order: 861,
  name: 'Unread-material nudge: a reminder to students who have not opened the class materials',
  who: ['trainer', 'admin'],
  summary:
    'For each class starting in the next N hours that has published materials, every enrolled student with no recorded open of any of them gets one notification naming the number of unopened files. Opens come from the material access log; a student who opened any file is left alone.',
  def: { windowHours: 24, minMaterials: 1 },
  labels: { windowHours: 'Class starts within (hours)', minMaterials: 'Minimum published files' },
  ranges: { windowHours: '1..168', minMaterials: '1..50' },
  everyMs: 1800000,
  rows: 'log',
  cols: [
    { key: 'at', label: 'When', fmt: 'time' },
    { key: 'title', label: 'Class' },
    { key: 'nudged', label: 'Students nudged' },
    { key: 'files', label: 'Files' },
  ],
  run(ctx, cfg) {
    const L = b7t(ctx)('material_nudges');
    const now = Date.now();
    let total = 0;
    for (const s of ctx.db
      .t('sessions')
      .where(
        s =>
          ['scheduled', 'open'].includes(s.status) &&
          s.plannedStart > now &&
          s.plannedStart - now < cfg.windowHours * HOUR_MS,
      )) {
      if (L.find(x => x.sessionId === s.id)) continue;
      const mats = ctx.db.t('materials').where(m => m.sessionId === s.id && m.status === 'published');
      if (mats.length < cfg.minMaterials) continue;
      const c = ctx.db.t('classes').get(s.classId);
      const ids = new Set(mats.map(m => m.id));
      const opened = new Set(
        ctx.db
          .t('material_access')
          .where(a => ids.has(a.materialId))
          .map(a => a.userId),
      );
      const todo = ctx.kit
        .rosterOf(s)
        .filter(u => ctx.db.t('users').get(u)?.role === 'student' && !opened.has(u));
      if (todo.length)
        ctx.notify(todo, {
          type: 'material.unopened',
          sessionId: s.id,
          title: 'Open your class materials',
          body: `${c.title} has ${mats.length} file(s) to read before class. You have not opened any yet.`,
          dedupeKey: 'b7mat:' + s.id,
        });
      L.insert({ at: now, sessionId: s.id, title: c.title, nudged: todo.length, files: mats.length });
      total += todo.length;
    }
    return { nudged: total };
  },
  extra: ctx => ({
    log: b7t(ctx)('material_nudges')
      .all()
      .sort((a, b) => b.at - a.at)
      .slice(0, 50),
  }),
});
