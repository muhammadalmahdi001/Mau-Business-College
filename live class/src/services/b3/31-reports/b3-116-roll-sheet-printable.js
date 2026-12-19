// B3-116: printable class roll sheet (HTML page set up for A4 print) with a signature column, for classes where a paper register is still kept in the room.
import { letterhead, letterheadCentred } from '../../../lib/brand.js';
export default {
  id: 'roll-sheet-printable',
  order: 171.3,
  group: 'reports',
  codes: {
    'B3-116': ['B', 'Printable roll sheet: A4 HTML with signature column, trainer and class details'],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Printable roll sheet',
    summary:
      'Opens as a print-ready page (use the browser Print / Save as PDF). Lists the enrolled roster alphabetically with a blank signature cell. Marks recorded in the system are NOT printed, so paper and system registers stay independent.',
    actions: [
      {
        id: 'dl',
        label: 'Download roll sheet',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/roll-sheet',
        fields: [],
        render: { type: 'download', file: 'roll-sheet.html' },
      },
    ],
  },
  init(ctx) {
    const esc = s =>
      String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    ctx.route('GET', '/api/v1/sessions/:sid/b3/roll-sheet', { need: 'teaching' }, r => {
      const s = r.session,
        c = r.cls;
      const people = ctx.kit
        .rosterOf(s)
        .map(id => ctx.kit.user(id))
        .filter(u => u && u.role === 'student')
        .sort((a, b) => (a.name < b.name ? -1 : 1));
      const html = `<!doctype html><meta charset=utf-8><title>Roll sheet</title><style>@page{size:A4;margin:14mm}body{font:12px Arial}table{border-collapse:collapse;width:100%}td,th{border:1px solid #444;padding:6px}th{background:#eee;text-align:left}td.sig{width:35%}</style>${letterhead('Class roll sheet')}<h2>${esc(c.title)}</h2><p>Cohort ${esc(c.cohortId)} · ${esc(new Date(s.plannedStart).toISOString().slice(0, 16).replace('T', ' '))} UTC · Trainer: ${esc(ctx.kit.userName(ctx.kit.leadIdOf(s)))}</p><table><tr><th>#</th><th>ID</th><th>Name</th><th>Signature</th></tr>${people.map((u, i) => `<tr><td>${i + 1}</td><td>${esc(u.externalId)}</td><td>${esc(u.name)}</td><td class=sig></td></tr>`).join('')}</table>`;
      ctx.kit.audit(
        'report.exported',
        { report: 'roll-sheet', rows: people.length },
        { sessionId: s.id, actorId: r.user.id, actorRole: r.access.relation },
      );
      return {
        __raw: {
          body: html,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'content-disposition': 'attachment; filename="roll-sheet.html"',
          },
        },
      };
    });
  },
};
