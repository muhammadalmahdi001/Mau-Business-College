// Batch 3 smoke: boots one server, seeds history, then (1) exercises every automation once, (2) calls every read-only feature action as the roles allowed to see it, (3) runs per-group tests from tools/tests/*.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start } from './lib/h.js';
import { seedHistory } from './lib/seed.js';
const T = await start();
const { ctx, call, login, ok } = T;
const t0 = Date.now();
const only = process.argv[2];
const tr = await login('TR001'),
  tr2 = await login('TR002'),
  adm = await login('ADM001'),
  st1 = await login('ST001'),
  st2 = await login('ST002');
ok(tr.token && adm.token && st1.token, 'logins');
if (ctx.services.some(m => m.id === 'monitoring-gate'))
  await call(adm.token, 'PUT', '/api/v1/b6/privacy/monitoring-gate', {
    reference: 'TEST-DPIA-1',
    approvedBy: 'Test DPO',
    validDays: 1,
  });
const ids = seedHistory(ctx);
const sid = ids.sessions[ids.sessions.length - 1 - 6 > 0 ? 7 : 0] || ids.sessions[0];
const lastIct = ctx.db
  .t('sessions')
  .where(s => ctx.db.t('classes').get(s.classId).cohortId === 'C2026-ICT')
  .sort((a, b) => b.plannedStart - a.plannedStart)[0].id;
const U = ext => ctx.identity.ensure(ext);
const W = { tr, tr2, adm, st1, st2, sid: lastIct, ids, U };
// ---- 1. wiring: ui descriptors match the catalog
const cat = (await call(adm.token, 'GET', '/api/v1/b3/catalog')).j;
ok(cat.features.length > 40, 'admin global catalog has features: ' + cat.features.length);
const scat = (await call(tr.token, 'GET', '/api/v1/b3/catalog?sid=' + lastIct)).j;
ok(scat.features.length > 20, 'trainer session catalog has features: ' + scat.features.length);
// ---- 2. automations run once without throwing
let autoFail = 0,
  autoRan = 0;
for (const [id, a] of ctx.kit.automations) {
  if (id === 'backup-scheduler') continue;
  try {
    await a.run(true);
    autoRan++;
  } catch (e) {
    autoFail++;
    ok(false, `automation ${id} threw: ${e.message}`);
  }
}
ok(autoRan > 20, `automations run: ${autoRan}`);
// ---- 3. generic read-only exercise of every catalogued GET action
const sample = (f, ctxv) => {
  const n = f.name;
  if (n === 'cohortId') return 'C2026-ICT';
  if (n === 'sessionId') return ctxv.sid;
  if (n === 'quizId') return ids.quizzes[0];
  if (n === 'studentId' || n === 'userId') return U('ST001').id;
  if (n === 'recordingId') return undefined;
  if (f.default !== undefined) return f.default;
  return undefined;
};
const generic = { called: 0, skipped: 0, bad: [] };
const SKIP = new Set(['b3-040-ics-feed:dl']);
async function exercise(tok, label, features, sidv) {
  for (const f of features)
    for (const a of f.actions) {
      if (
        a.method !== 'GET' ||
        (a.render?.type === 'download' && /\.(pdf|xlsx)$/.test(a.render.file || '') === false && false)
      )
        continue;
      let p = a.path.replace(':sid', sidv || lastIct);
      const q = new URLSearchParams();
      let missing = false;
      for (const fl of a.fields || []) {
        if (p.includes(':' + fl.name)) {
          const v = sample(fl, { sid: lastIct });
          if (v === undefined) {
            missing = true;
            break;
          }
          p = p.replace(':' + fl.name, encodeURIComponent(v));
          continue;
        }
        const v = sample(fl, { sid: lastIct });
        if (v === undefined) {
          if (!fl.optional) missing = true;
          continue;
        }
        q.set(fl.name, v);
      }
      if (missing) {
        generic.skipped++;
        continue;
      }
      const r = await call(tok, 'GET', p + (q.toString() ? '?' + q : ''), undefined, {
        binary: a.render?.type === 'download',
      });
      generic.called++;
      (generic.codes ??= {})[r.s] = (generic.codes[r.s] || 0) + 1;
      if (r.s >= 400 && r.s < 500)
        (generic.four ??= []).push(`${label} ${f.code} ${a.id} ${r.s} ${r.j?.error || ''}`);
      if (r.s >= 500)
        generic.bad.push(`${label} ${f.code} ${a.id} ${p} → ${r.s} ${JSON.stringify(r.j).slice(0, 160)}`);
    }
}
await exercise(adm.token, 'admin', cat.features);
await exercise(tr.token, 'trainer-global', (await call(tr.token, 'GET', '/api/v1/b3/catalog')).j.features);
await exercise(tr.token, 'trainer-session', scat.features, lastIct);
await exercise(st1.token, 'student-global', (await call(st1.token, 'GET', '/api/v1/b3/catalog')).j.features);
const sc = (await call(st1.token, 'GET', '/api/v1/b3/catalog?sid=' + lastIct)).j.features || [];
await exercise(st1.token, 'student-session', sc, lastIct);
await exercise(
  adm.token,
  'admin-session',
  (await call(adm.token, 'GET', '/api/v1/b3/catalog?sid=' + lastIct)).j.features,
  lastIct,
);
for (const b of generic.bad) ok(false, 'generic 5xx: ' + b);
ok(generic.called > 80, `generic GET exercise called ${generic.called} actions (skipped ${generic.skipped})`);
if (process.env.V) console.log(generic.four?.join('\n'));
console.log('codes', JSON.stringify(generic.codes));
console.log(`generic: called ${generic.called}, skipped ${generic.skipped}, 5xx ${generic.bad.length}`);
// ---- 4. group tests
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tests');
for (const f of fs
  .readdirSync(dir)
  .filter(x => x.endsWith('.js'))
  .sort()) {
  if (only && !f.includes(only)) continue;
  const t1 = Date.now();
  try {
    const m = await import('./tests/' + f);
    await m.default(T, W);
  } catch (e) {
    ok(false, `${f} crashed: ${e.stack?.split('\n').slice(0, 3).join(' | ')}`);
  }
  console.log(`  ${f} ${Date.now() - t1}ms`);
}
const s = T.summary();
console.log(`smoke3: ${s.pass} passed, ${s.fail} failed (${Math.round((Date.now() - t0) / 1000)}s)`);
process.exit(s.fail ? 1 : 0);
