// B7-071: for each material of a class, how many enrolled students opened it, and who has opened nothing at all.
import { svc, get, tbl, pct } from '../../../lib/b7.js';
export default svc({
  id: 'material-reach-report',
  code: 'B7-071',
  group: 'engage7',
  order: 913,
  scope: 'session',
  who: ['teaching'],
  name: 'Material reach: per file, how many students opened it, and who opened nothing',
  summary:
    'Counts distinct students from the material access log against the class roster. The list of students who opened none of the published files is shown by name to staff so a personal follow-up can be made. Opens by staff are ignored.',
  actions: [
    get(
      'Reach',
      '/api/v1/sessions/:sid/b7/material-reach',
      {
        type: 'table',
        rows: 'materials',
        cols: [
          { key: 'title', label: 'Material' },
          { key: 'opened', label: 'Students who opened' },
          { key: 'reachPct', label: 'Reach %' },
          { key: 'lastOpen', label: 'Last opened', fmt: 'time' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['teaching'] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b7/material-reach', { need: 'teaching' }, r => {
      const roster = ctx.kit.rosterOf(r.session).filter(u => ctx.db.t('users').get(u)?.role === 'student');
      const mats = ctx.db.t('materials').where(m => m.sessionId === r.session.id && m.status === 'published');
      const any = new Set();
      const rows = mats.map(m => {
        const acc = ctx.db
          .t('material_access')
          .where(a => a.materialId === m.id && roster.includes(a.userId));
        const who = new Set(acc.map(a => a.userId));
        who.forEach(u => any.add(u));
        return {
          title: m.title,
          opened: who.size,
          reachPct: pct(who.size, roster.length, 0),
          lastOpen: acc.reduce((t, a) => Math.max(t, a.ts), 0) || null,
        };
      });
      const none = roster.filter(u => !any.has(u)).map(u => ctx.kit.userName(u));
      return {
        materials: rows,
        notOpenedAny: none,
        summary: mats.length
          ? `${none.length} of ${roster.length} students have opened none of the ${mats.length} file(s).${none.length ? ' Names: ' + none.slice(0, 15).join(', ') + (none.length > 15 ? '…' : '') : ''}`
          : 'No published materials.',
      };
    });
  },
});
