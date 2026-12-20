// Known-answer tests for B9-076..B9-084 (operations reviews).
import { mkClass, ended } from '../lib/mk8.js';
import { isolate, rowOf } from '../lib/iso9.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr } = W;
  isolate(ctx);
  const A = p => call(adm.token, 'GET', p);
  const uid = e => ctx.identity.ensure(e).id;
  // B9-076
  ctx.db.t('kv').insert({ id: 'b9test:big', v: 'x'.repeat(80 * 1024) });
  let r = (await A('/api/v1/b9/ops/oversized-rows')).j;
  const big = rowOf(r.rows, 'id', 'b9test:big');
  ok(
    big && big.table === 'kv' && big.kb >= 78 && big.kb <= 82,
    'B9-076 the 80 KB row is found: ' + JSON.stringify(big),
  );
  ok(
    (await A('/api/v1/b9/ops/oversized-rows?limitKb=200')).j.rows.every(x => x.id !== 'b9test:big'),
    'B9-076 higher limit hides it',
  );
  ctx.db.t('kv').remove('b9test:big');
  // B9-077
  const U = ctx.db.t('users');
  U.insert({ externalId: 'DUPX1', name: 'Dup One', role: 'student' });
  U.insert({ externalId: 'dupx1 ', name: 'Dup One B', role: 'student' });
  U.insert({ externalId: 'NAME1', name: 'Same Person', role: 'student' });
  U.insert({ externalId: 'NAME2', name: 'same person', role: 'student' });
  r = (await A('/api/v1/b9/ops/duplicate-identities')).j;
  ok(
    rowOf(r.rows, 'key', 'dupx1')?.kind.startsWith('certain') &&
      r.rows.some(x => x.kind.startsWith('possible') && x.key === 'same person / student'),
    'B9-077 certain duplicate by external id and possible one by name: ' + JSON.stringify(r.rows),
  );
  // B9-078
  r = (await A('/api/v1/b9/ops/automation-load')).j;
  ok(
    r.rows.length === ctx.kit.automations.size && r.runsPerHour > 0 && r.rows.every(x => x.everyS >= 0),
    'B9-078 every automation listed: ' + r.rows.length,
  );
  // B9-079
  const c = mkClass(ctx, { title: 'Stale' });
  const se = ended(ctx, c, Date.now() - 86400000);
  const mem = ctx.db.t('memberships').insert({
    sessionId: se.id,
    userId: uid('ST004'),
    role: 'student',
    state: 'active',
    joinedAt: se.actualStart,
  });
  r = (await A('/api/v1/b9/ops/stale-memberships')).j;
  ok(r.rows.length === 1 && r.rows[0].status === 'ended', 'B9-079 one stale seat: ' + JSON.stringify(r.rows));
  ok(
    (await call(tr.token, 'POST', '/api/v1/b9/ops/stale-memberships/fix', {})).s === 403,
    'B9-079 trainer cannot fix',
  );
  const fx = await call(adm.token, 'POST', '/api/v1/b9/ops/stale-memberships/fix', {});
  ok(
    fx.s === 200 &&
      fx.j.result.fixed === 1 &&
      ctx.db.t('memberships').get(mem.id).state === 'left' &&
      (await A('/api/v1/b9/ops/stale-memberships')).j.rows.length === 0,
    'B9-079 fixed to left, none remain',
  );
  // B9-080
  ctx.db.t('kv').insert({ id: 'b9kv:a', v: 'a'.repeat(2048) });
  ctx.db.t('kv').insert({ id: 'b9kv:b', v: 'b' });
  r = (await A('/api/v1/b9/ops/kv-footprint')).j;
  const kv = rowOf(r.rows, 'prefix', 'b9kv');
  ok(
    kv && kv.keys === 2 && kv.largest === 'b9kv:a' && kv.kb >= 2 && kv.kb < 2.2,
    'B9-080 prefix b9kv has 2 keys, ~2 KB: ' + JSON.stringify(kv),
  );
  // B9-081
  r = (await A('/api/v1/b9/ops/runtime')).j.result;
  ok(
    r.node === process.version && r.rssMb > 10 && r.cpus > 0 && r.pid === process.pid,
    'B9-081 fingerprint matches this process: ' + JSON.stringify(r),
  );
  // B9-082
  ctx.db.t('chat').insert({
    sessionId: 'x',
    userId: 'y',
    kind: 'msg',
    text: 'from the future',
    ts: Date.now() + 2 * 86400000,
  });
  r = (await A('/api/v1/b9/ops/future-dated')).j;
  const fd = r.rows.find(x => x.table === 'chat' && x.field === 'ts');
  ok(
    fd &&
      fd.rows === 1 &&
      fd.maxAheadMin >= 2870 &&
      !r.rows.some(x => x.table === 'sessions' && x.field === 'createdAt'),
    'B9-082 one chat row two days ahead: ' + JSON.stringify(fd),
  );
  // B9-083
  ctx.db.t('invites').insert({ id: 'bad id' });
  r = (await A('/api/v1/b9/ops/id-format')).j;
  ok(
    rowOf(r.rows, 'table', 'invites')?.odd >= 1 &&
      rowOf(r.rows, 'table', 'invites').example === 'bad id' &&
      !rowOf(r.rows, 'table', 'kv'),
    'B9-083 hand-made id found, key-value table skipped: ' + JSON.stringify(r.rows.slice(0, 3)),
  );
  // B9-084
  r = (await A('/api/v1/b9/ops/table-share')).j;
  const sum = r.rows.reduce((a, x) => a + x.sharePct, 0);
  ok(
    Math.abs(sum - 100) < 1 && r.rows[0].kb >= r.rows[r.rows.length - 1].kb && r.totalKb > 0,
    'B9-084 shares add to 100% (' + Math.round(sum * 10) / 10 + ') and are sorted',
  );
  for (const u of ctx.db.t('users').where(u => ['DUPX1', 'dupx1 ', 'NAME1', 'NAME2'].includes(u.externalId)))
    ctx.db.t('users').remove(u.id);
  for (const k of ['b9kv:a', 'b9kv:b']) ctx.db.t('kv').remove(k);
  ctx.db.t('invites').remove('bad id');
}
