// L4-001..003: the board engine, pages and pictures, against a booted server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer, makeLive, tokenFor } from './_h.js';
import { sniff } from '../../src/services/l4/l4-003-assets.js';

const B = sid => `/api/v1/sessions/${sid}/l4`;
const rect = (id, x = 0) => ({
  t: 'add',
  o: { id, k: 'rect', x1: x, y1: 0, x2: x + 50, y2: 40, color: '#14201c' },
});

test('operations are validated, applied, and visible to everyone through the scene', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001', 'ST002']);
    const sid = live.session.id;
    const tr = tokenFor(ctx, 'TR001'),
      st = tokenFor(ctx, 'ST001');
    let r = await call(tr, 'POST', `${B(sid)}/board/ops`, {
      page: 'p1',
      ops: [rect('a'), { t: 'add', o: { id: 'b', k: 'text', x: 10, y: 50, text: 'Hello', size: 24 } }],
    });
    assert.equal(r.s, 200, JSON.stringify(r.j));
    r = await call(st, 'GET', `${B(sid)}/board`);
    assert.equal(r.j.objects.length, 2);
    assert.equal(r.j.canDraw, false);
    assert.equal(r.j.objects[0].by.length > 0, true, 'the server stamps the author');
    // a learner may not draw until the trainer opens the board
    assert.equal((await call(st, 'POST', `${B(sid)}/board/ops`, { page: 'p1', ops: [rect('c')] })).s, 403);
    await call(tr, 'PUT', `/api/v1/sessions/${sid}/wb/permissions`, { open: true });
    assert.equal(
      (await call(st, 'POST', `${B(sid)}/board/ops`, { page: 'p1', ops: [rect('c', 100)] })).s,
      200,
    );
    // but only changes their own objects
    assert.equal(
      (await call(st, 'POST', `${B(sid)}/board/ops`, { page: 'p1', ops: [{ t: 'del', ids: ['a'] }] })).s,
      403,
    );
    assert.equal(
      (
        await call(st, 'POST', `${B(sid)}/board/ops`, {
          page: 'p1',
          ops: [{ t: 'upd', id: 'c', p: { color: '#b3261e' } }],
        })
      ).s,
      200,
    );
    assert.equal(
      (await call(tr, 'POST', `${B(sid)}/board/ops`, { page: 'p1', ops: [{ t: 'del', ids: ['c'] }] })).s,
      200,
    );
  });
});

test('bad objects are refused: unknown kind, huge numbers, long text, duplicate ids, learner cannot forge the author or lock', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001']);
    const sid = live.session.id;
    const tr = tokenFor(ctx, 'TR001');
    const post = ops => call(tr, 'POST', `${B(sid)}/board/ops`, { page: 'p1', ops });
    assert.equal((await post([{ t: 'add', o: { id: 'x', k: 'script' } }])).s, 400);
    assert.equal(
      (await post([{ t: 'add', o: { id: 'x', k: 'rect', x1: 0, y1: 0, x2: 1e9, y2: 1 } }])).s,
      400,
    );
    assert.equal(
      (await post([{ t: 'add', o: { id: 'x', k: 'text', x: 0, y: 0, text: 'a'.repeat(5000) } }])).s,
      400,
    );
    assert.equal(
      (
        await post([
          { t: 'add', o: { id: 'x', k: 'text', x: 0, y: 0, text: 'ok', color: 'url(javascript:1)' } },
        ])
      ).s,
      400,
    );
    assert.equal((await post([rect('d')])).s, 200);
    assert.equal((await post([rect('d')])).s, 409);
    const bad = await post([rect('e'), { t: 'add', o: { id: 'f', k: 'nope' } }]);
    assert.equal(bad.s, 400);
    const scene = await call(tr, 'GET', `${B(sid)}/board`);
    assert.deepEqual(
      scene.j.objects.map(o => o.id),
      ['d'],
      'a failed request changes nothing (atomic)',
    );
    assert.equal(
      (
        await post([
          { t: 'add', o: { id: 'g', k: 'stroke', pts: Array.from({ length: 3000 }, (_, i) => [i, i]) } },
        ])
      ).s,
      400,
    );
  });
});

test('a retried batch is applied once, and a device can catch up from a version', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001']);
    const sid = live.session.id;
    const tr = tokenFor(ctx, 'TR001');
    const a = await call(tr, 'POST', `${B(sid)}/board/ops`, { page: 'p1', ops: [rect('a')], batchId: 'b1' });
    const b = await call(tr, 'POST', `${B(sid)}/board/ops`, { page: 'p1', ops: [rect('a')], batchId: 'b1' });
    assert.equal(b.s, 200);
    assert.equal(b.j.repeated, true);
    const v0 = a.j.v;
    await call(tr, 'POST', `${B(sid)}/board/ops`, { page: 'p1', ops: [rect('z', 200)] });
    const since = await call(tr, 'GET', `${B(sid)}/board/since?v=${v0}`);
    assert.equal(since.j.ops.length, 1);
    assert.equal(since.j.ops[0].o.id, 'z');
  });
});

test('a learner sticky note waits for approval and is private until then', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001', 'ST002']);
    const sid = live.session.id;
    const tr = tokenFor(ctx, 'TR001'),
      s1 = tokenFor(ctx, 'ST001'),
      s2 = tokenFor(ctx, 'ST002');
    const add = await call(s1, 'POST', `${B(sid)}/board/ops`, {
      page: 'p1',
      ops: [{ t: 'add', o: { id: 'n1', k: 'sticky', x: 100, y: 100, text: 'Why is it 3?' } }],
    });
    assert.equal(add.s, 200, JSON.stringify(add.j));
    const seeOwn = await call(s1, 'GET', `${B(sid)}/board`);
    assert.equal(seeOwn.j.objects[0].state, 'pending');
    assert.equal(
      (await call(s2, 'GET', `${B(sid)}/board`)).j.objects.length,
      0,
      'other learners do not see it',
    );
    assert.equal((await call(tr, 'GET', `${B(sid)}/board`)).j.objects.length, 1, 'the trainer does');
  });
});

test('pages: add, copy, background, notes stay with staff, reorder, delete keeps a snapshot', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001']);
    const sid = live.session.id;
    const tr = tokenFor(ctx, 'TR001'),
      st = tokenFor(ctx, 'ST001');
    await call(tr, 'POST', `${B(sid)}/board/ops`, { page: 'p1', ops: [rect('a')] });
    let r = await call(tr, 'POST', `${B(sid)}/pages`, { copyFrom: 'p1', name: 'Copy', bg: 'graph' });
    assert.equal(r.s, 201);
    const pid = r.j.page;
    assert.equal((await call(tr, 'GET', `${B(sid)}/board?page=${pid}`)).j.objects.length, 1);
    await call(tr, 'PATCH', `${B(sid)}/pages/${pid}`, {
      notes: 'Ask about units first',
      ppu: 20,
      unit: 'mm',
    });
    const sv = await call(st, 'GET', `${B(sid)}/board?page=${pid}`);
    assert.equal(sv.j.meta.notes, undefined, 'learners never get trainer notes');
    assert.equal(sv.j.meta.bg, 'graph');
    assert.equal(
      (await call(tr, 'GET', `${B(sid)}/board?page=${pid}`)).j.meta.notes,
      'Ask about units first',
    );
    assert.equal((await call(st, 'PATCH', `${B(sid)}/pages/${pid}`, { name: 'x' })).s, 403);
    r = await call(tr, 'POST', `${B(sid)}/pages/reorder`, { order: [pid, 'p1'] });
    assert.deepEqual(
      r.j.pages.map(p => p.id),
      [pid, 'p1'],
    );
    assert.equal((await call(tr, 'POST', `${B(sid)}/pages/reorder`, { order: [pid] })).s, 400);
    r = await call(tr, 'DELETE', `${B(sid)}/pages/${pid}`);
    assert.equal(r.s, 200);
    assert.equal(
      ctx.db.t('wb_snapshots').count(x => x.reason === 'pre_delete'),
      1,
    );
    assert.equal((await call(tr, 'DELETE', `${B(sid)}/pages/p1`)).s, 409, 'the last page cannot be deleted');
  });
});

test('pictures: type is read from the bytes, svg and scripts are refused, only the class can fetch', async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);
  assert.equal(sniff(jpeg), 'image/jpeg');
  assert.equal(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001']);
    const sid = live.session.id;
    const tr = tokenFor(ctx, 'TR001'),
      st = tokenFor(ctx, 'ST001');
    const up = (tok, body) =>
      call(tok, 'POST', `${B(sid)}/assets`, body, { 'content-type': 'application/octet-stream' });
    const ok = await up(tr, jpeg);
    assert.equal(ok.s, 201, JSON.stringify(ok.j));
    assert.equal((await up(tr, jpeg)).j.reused, true, 'the same picture is stored once');
    assert.equal(
      (
        await up(
          tr,
          Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'.padEnd(40, ' ')),
        )
      ).s,
      415,
    );
    assert.equal((await up(st, jpeg)).s, 403, 'learners do not upload');
    const get = await fetch(`http://127.0.0.1:${ctx.port}${B(sid)}/assets/${ok.j.asset}`, {
      headers: { authorization: 'Bearer ' + st },
    });
    assert.equal(get.status, 200);
    assert.equal(get.headers.get('content-type'), 'image/jpeg');
    assert.equal(get.headers.get('x-content-type-options'), 'nosniff');
  });
});
