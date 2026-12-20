// B9-064: a printable class register (names, blank sign-in and sign-out columns) for use when the network is down.
import { letterhead, letterheadCentred } from '../../../lib/brand.js';
import { docSvc, esc, lp, mine } from '../../../lib/b9.js';
export default docSvc({
  id: 'paper-fallback-register',
  code: 'B9-064',
  order: 2064,
  path: '/api/v1/b9/reports/paper-register',
  file: 'paper-register.html',
  name: 'Paper fallback register: print it before class in case the network fails',
  summary:
    'For one session the cohort roll in alphabetical order with empty Time-in, Time-out and Signature boxes, the class details and a line for the trainer to sign. Entries from the paper sheet can later be turned into correction requests with evidence.',
  fields: [{ name: 'sessionId', label: 'Session id', type: 'text' }],
  build(ctx, r) {
    const s = ctx.db.t('sessions').get(String(r.query.sessionId || ''));
    if (!s) throw new ctx.HttpError(404, 'session_not_found');
    if (!mine(ctx, r, s)) throw new ctx.HttpError(403, 'not_your_class');
    const c = ctx.kit.cls(s);
    const names = ctx.kit
      .rosterOf(s)
      .filter(u => ctx.kit.user(u)?.role === 'student')
      .map(u => ctx.kit.userName(u))
      .sort((a, b) => a.localeCompare(b));
    const p = lp(s.plannedStart);
    return {
      body: `<!doctype html><meta charset="utf-8"><title>Register</title><style>body{font:13px system-ui;margin:20px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #444;padding:7px;text-align:left}td{height:22px}@media print{button{display:none}}</style>${letterhead('Paper attendance register')}<h1>${esc(c.title)}</h1><p>${esc(c.cohortId)} — ${p.key} ${String(p.hh).padStart(2, '0')}:${String(p.mm).padStart(2, '0')} — Trainer: ${esc(ctx.kit.userName(ctx.kit.leadIdOf(s)))}</p><table><tr><th>#</th><th>Name</th><th>Time in</th><th>Time out</th><th>Signature</th></tr>${names.map((n, i) => `<tr><td>${i + 1}</td><td>${esc(n)}</td><td></td><td></td><td></td></tr>`).join('')}</table><p>Trainer signature: ______________________</p>`,
      summary: `${names.length} name(s).`,
      facts: { names: names.length },
    };
  },
});
