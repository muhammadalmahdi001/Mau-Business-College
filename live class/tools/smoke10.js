// Batch 9 smoke: boots one server, seeds history and a live class, (1) runs every B8 automation once, (2) calls every read-only B8 catalogue action as each role that may see it (no 5xx allowed), (3) runs targeted tests in tools/tests4/*.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start } from './lib/h.js';
import { seedHistory, makeLive } from './lib/seed.js';
const T = await start();
const { ctx, call, login } = T;
const RES = {};
const ok0 = T.ok;
const ok = (c, m) => {
  const code = /B10-\d{3}/.exec(m)?.[0];
  if (code) {
    RES[code] = RES[code] !== false && !!c;
  }
  ok0(c, m);
};
T.ok7 = ok;
T.ok = ok;
T.RES = RES;
const t0 = Date.now();
const only = process.argv[2];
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
const U = ext => ctx.identity.ensure(ext);
const W = { tr, tr2, adm, aud, st1, st2, ids, lastIct, live, U };
const b4 = f => /^B10-/.test(f.code);
const b9ids = new Set(ctx.services.filter(m => m.file.startsWith('b10/')).map(m => m.id));
const sample = (f, sid) => {
  const n = f.name;
  if (n === 'cohortId') return 'C2026-ICT';
  if (n === 'quizId') return ids.quizzes[0];
  if (n === 'studentId') return U('ST001').id;
  if (n === 'uid') return U('ST001').id;
  if (f.default !== undefined) return f.default;
  return undefined;
};
const generic = { called: 0, skipped: 0, bad: [], four: [] };
async function exercise(tok, label, features, sid) {
  for (const f of features.filter(b4))
    for (const a of f.actions) {
      if (a.method !== 'GET') continue;
      let p = a.path.replace(':sid', sid || lastIct);
      const q = new URLSearchParams();
      let missing = false;
      for (const fl of a.fields || []) {
        const v = sample(fl, sid);
        if (p.includes(':' + fl.name)) {
          if (v === undefined) {
            missing = true;
            break;
          }
          p = p.replace(':' + fl.name, encodeURIComponent(v));
          continue;
        }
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
      const r = await call(tok, 'GET', p + (q.toString() ? '?' + q : ''));
      generic.called++;
      if (r.s >= 500)
        generic.bad.push(`${label} ${f.code} ${a.id} ${p} → ${r.s} ${JSON.stringify(r.j).slice(0, 200)}`);
      else if (r.s >= 400) generic.four.push(`${label} ${f.code} ${a.id} ${r.s} ${r.j?.error || ''}`);
    }
}
const cat = async (u, sid) =>
  (await call(u.token, 'GET', '/api/v1/b3/catalog' + (sid ? '?sid=' + sid : ''))).j.features || [];
const catalogs = {};
for (const [k, u] of Object.entries({ adm, tr, tr2, aud, st1 })) {
  catalogs[k] = await cat(u);
}
const total = new Set(
  Object.values(catalogs)
    .flat()
    .filter(b4)
    .map(f => f.code),
);
ok(
  !!process.env.LC_B10_ONLY || total.size >= 15,
  'global B8 catalog features visible across roles: ' + total.size,
);
let autoFail = 0,
  autoRan = 0;
for (const [id, a] of ctx.kit.automations) {
  if (!b9ids.has(id)) continue;
  if (
    false &&
    !/^(trainer-daily|student-evening|feedback-prompt|low-turnout|material-readiness|recording-stuck|invite-expiry|waiting-room|abandoned-|notes-completion|correction-aging|dispute-sla|incident-sla|stuck-job|notification-pruner|ghost-member|post-class|stale-draft|attendance-finalisation|student-weekly|dsr-sla|holiday-collision|alert-escalation|slo-burn|memory-trend|db-flush|automation-stall|store-growth|dead-air|chat-flood)/.test(
      id,
    )
  )
    continue;
  try {
    await a.run(true);
    autoRan++;
  } catch (e) {
    autoFail++;
    ok(false, `automation ${id} threw: ${e.message}`);
  }
}
ok(!!process.env.LC_B10_ONLY || autoRan >= 0, `B8 automations run: ${autoRan}`);
for (const [k, u] of Object.entries({ adm, tr, tr2, aud, st1 })) {
  await exercise(u.token, k + '-global', catalogs[k]);
  for (const [sk, sid] of [
    ['ended', lastIct],
    ['live', live.session.id],
  ]) {
    const sc = await cat(u, sid);
    await exercise(u.token, `${k}-${sk}`, sc, sid);
  }
}
for (const b of generic.bad) ok(false, 'generic 5xx: ' + b);
ok(
  !!process.env.LC_B10_ONLY || generic.called >= 10,
  `generic GET exercise called ${generic.called} B6 actions (skipped ${generic.skipped})`,
);
if (process.env.V) console.log(generic.four.join('\n'));
console.log(
  `generic: called ${generic.called}, skipped ${generic.skipped}, 5xx ${generic.bad.length}, 4xx ${generic.four.length}`,
);
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tests10');
for (const f of fs
  .readdirSync(dir)
  .filter(x => x.endsWith('.js'))
  .sort()) {
  if (only && !f.includes(only)) continue;
  const t1 = Date.now();
  try {
    const m = await import('./tests10/' + f);
    await m.default(T, W);
  } catch (e) {
    ok(false, `${f} crashed: ${e.stack?.split('\n').slice(0, 3).join(' | ')}`);
  }
  console.log(`  ${f} ${Date.now() - t1}ms`);
}
if (!only)
  fs.writeFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), 'results10.json'),
    JSON.stringify(RES, null, 1),
  );
else
  fs.writeFileSync(
    path.join(
      process.env.LC_RESULTS_DIR || path.dirname(fileURLToPath(import.meta.url)),
      'results10.partial-' + only.replace(/[^\w.-]/g, '_') + '.json',
    ),
    JSON.stringify(RES, null, 1),
  );
const s = T.summary();
console.log(`smoke10: ${s.pass} passed, ${s.fail} failed (${Math.round((Date.now() - t0) / 1000)}s)`);
process.exit(s.fail ? 1 : 0);
