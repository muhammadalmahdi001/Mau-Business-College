// Batch 11 smoke: boots one server, seeds history and a live class, runs the targeted tests in tools/tests11/*.js, then calls every read-only B11 action once as each role (no 5xx allowed).
// LC_B11_TEST=<substring> runs only matching test files (partial results go to results11.partial-*.json).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start } from './lib/h.js';
import { seedHistory, makeLive } from './lib/seed.js';
const here = path.dirname(fileURLToPath(import.meta.url));
const only = process.env.LC_B11_TEST || '';
const t0 = Date.now();
const T = await start();
const { ctx, call, login } = T;
const RES = {};
const ok0 = T.ok;
const ok = (c, m) => {
  const code = /B11-\d{3}/.exec(m)?.[0];
  if (code) RES[code] = RES[code] !== false && !!c;
  ok0(c, m);
};
T.ok = ok;
T.RES = RES;
const tr = await login('TR001'),
  tr2 = await login('TR002'),
  adm = await login('ADM001'),
  aud = await login('AUD001'),
  st1 = await login('ST001'),
  st2 = await login('ST002');
ok(tr.token && adm.token && st1.token && aud.token, 'logins');
const ids = seedHistory(ctx);
const lastIct = ctx.db
  .t('sessions')
  .where(s => ctx.db.t('classes').get(s.classId).cohortId === 'C2026-ICT')
  .sort((a, b) => b.plannedStart - a.plannedStart)[0].id;
const live = makeLive(ctx, ['ST001', 'ST002', 'ST003']);
const W = { tr, tr2, adm, aud, st1, st2, ids, lastIct, live };
// every declared read-only action of a B11 service must answer without a server error for the roles that may use it
const b11 = f => /^B11-/.test(f.code);
const generic = { called: 0, bad: [] };
for (const [label, u] of Object.entries({ adm, tr, aud, st1 })) {
  for (const qs of ['', '?sid=' + live.session.id]) {
    const feats = ((await call(u.token, 'GET', '/api/v1/b3/catalog' + qs)).j.features || []).filter(b11);
    for (const f of feats)
      for (const a of f.actions || []) {
        if (a.method !== 'GET' || (a.fields || []).length) continue;
        const p = a.path.replace(':sid', live.session.id).replace(':rid', 'none').replace(':iid', 'none');
        const r = await call(u.token, 'GET', p);
        generic.called++;
        if (r.s >= 500)
          generic.bad.push(`${label} ${f.code} ${p} → ${r.s} ${JSON.stringify(r.j).slice(0, 160)}`);
      }
  }
}
for (const b of generic.bad) ok(false, 'generic 5xx: ' + b);
ok(generic.called >= 15, `generic GET exercise called ${generic.called} B11 actions`);
const dir = path.join(here, 'tests11');
for (const f of fs
  .readdirSync(dir)
  .filter(x => x.endsWith('.js'))
  .sort()) {
  if (only && !f.includes(only)) continue;
  const t1 = Date.now();
  try {
    const m = await import('./tests11/' + f);
    await m.default(T, W);
    console.log(`  ${f} ${Date.now() - t1} ms`);
  } catch (e) {
    ok(false, `${f} threw: ${e.stack?.split('\n').slice(0, 3).join(' | ')}`);
  }
}
fs.writeFileSync(
  path.join(here, only ? 'results11.partial-' + only.replace(/[^\w.-]/g, '_') + '.json' : 'results11.json'),
  JSON.stringify(RES, null, 1),
);
const s = T.summary();
console.log(`smoke11: ${s.pass} passed, ${s.fail} failed (${Math.round((Date.now() - t0) / 1000)}s)`);
process.exit(s.fail ? 1 : 0);
