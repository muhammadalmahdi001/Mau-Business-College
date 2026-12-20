// L4-004..017: the geometry, recognition, maths, dictation, library, export, timer, roster, turns, live, history, snapshot, prefs and poll services.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer, makeLive, tokenFor } from './_h.js';
import { pickFair, makeGroups } from '../../src/services/l4/l4-011-roster-tools.js';
import { cleanPrefs } from '../../src/services/l4/l4-016-prefs.js';

const B = sid => `/api/v1/sessions/${sid}/l4`;
const post = (call, tok, sid, path, body) => call(tok, 'POST', `${B(sid)}${path}`, body);

test('geometry: preview checks dimensions and gives the working; commit replaces a sketch and fits its space', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001']);
    const sid = live.session.id;
    const tr = tokenFor(ctx, 'TR001');
    let r = await post(call, tr, sid, '/geometry/preview', {
      kind: 'solid',
      shape: 'cuboid',
      dims: { l: 6, w: 4, h: 3 },
    });
    assert.equal(r.j.ok, true);
    assert.equal(r.j.measures.find(m => m.label === 'Volume').value, 72);
    r = await post(call, tr, sid, '/geometry/preview', {
      kind: 'plane',
      shape: 'triangle',
      dims: { mode: 'SSS', a: 1, b: 1, c: 5 },
    });
    assert.equal(r.j.ok, false);
    assert.match(r.j.error, /cannot close/);
    r = await post(call, tr, sid, '/geometry/preview', {
      kind: 'plane',
      shape: 'triangle',
      dims: { mode: 'SSA', a: 4, b: 6, A: 30 },
    });
    assert.equal(r.j.solutions, 2, 'the ambiguous case is reported');
    await post(call, tr, sid, '/board/ops', {
      page: 'p1',
      ops: [
        {
          t: 'add',
          o: {
            id: 's1',
            k: 'stroke',
            pts: [
              [0, 0],
              [100, 0],
            ],
          },
        },
      ],
    });
    r = await post(call, tr, sid, '/geometry/commit', {
      page: 'p1',
      kind: 'solid',
      shape: 'cube',
      dims: { a: 5 },
      view: 'oblique',
      x: 300,
      y: 200,
      fitW: 200,
      fitH: 200,
      replace: ['s1'],
      working: true,
    });
    assert.equal(r.s, 201, JSON.stringify(r.j));
    const board = (await call(tr, 'GET', `${B(sid)}/board`)).j;
    assert.deepEqual(board.objects.map(o => o.k).sort(), ['solid', 'text']);
    assert.equal(board.objects.find(o => o.k === 'solid').dims.a, 5);
    assert.match(board.objects.find(o => o.k === 'text').text, /Volume: a³ = 5³ = 125 cm³/);
    assert.equal(
      (
        await post(call, tr, sid, '/geometry/commit', {
          page: 'p1',
          kind: 'solid',
          shape: 'frustum',
          dims: { a: 3, b: 6, h: 2 },
        })
      ).s,
      422,
    );
    assert.equal(
      (
        await post(call, tokenFor(ctx, 'ST001'), sid, '/geometry/preview', {
          kind: 'solid',
          shape: 'cube',
          dims: { a: 1 },
        })
      ).s,
      403,
    );
  });
});

test('recognise: the server reads the selected strokes of a hand-drawn cube and a triangle', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001']);
    const sid = live.session.id;
    const tr = tokenFor(ctx, 'TR001');
    const line = (id, a, b) => ({
      t: 'add',
      o: {
        id,
        k: 'stroke',
        pts: Array.from({ length: 20 }, (_, i) => [
          a[0] + ((b[0] - a[0]) * i) / 19 + (i % 3),
          a[1] + ((b[1] - a[1]) * i) / 19 - (i % 2),
        ]),
      },
    });
    const f = [
        [100, 200],
        [220, 200],
        [220, 320],
        [100, 320],
      ],
      k = [
        [150, 150],
        [270, 150],
        [270, 270],
        [150, 270],
      ];
    const edges = [];
    for (let i = 0; i < 4; i++) edges.push([f[i], f[(i + 1) % 4]], [k[i], k[(i + 1) % 4]], [f[i], k[i]]);
    const ops = edges.map((e, i) => line('e' + i, e[0], e[1]));
    await post(call, tr, sid, '/board/ops', { page: 'p1', ops });
    const r = await post(call, tr, sid, '/recognize', { page: 'p1', ids: ops.map(o => o.o.id) });
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.equal(r.j.corners, 8);
    assert.equal(r.j.edges, 12);
    assert.equal(r.j.candidates[0].kind, 'solid');
    assert.ok(['cube', 'cuboid'].includes(r.j.candidates[0].shape));
    assert.ok(r.j.candidates[0].roles, 'edges are named so the pop-up can highlight them');
    assert.equal((await post(call, tr, sid, '/recognize', { page: 'p1', ids: ['nope'] })).s, 404);
  });
});

test('maths: spoken to formula, graph checks point at the broken line, analysis finds roots and the turning point', async () => {
  await withServer(async (ctx, call) => {
    const sid = makeLive(ctx, ['ST001']).session.id;
    const tr = tokenFor(ctx, 'TR001');
    let r = await post(call, tr, sid, '/math/formula', { spoken: 'x squared plus two x equals five' });
    assert.equal(r.j.src, 'x^2 + 2x = 5');
    r = await post(call, tr, sid, '/math/formula', {
      spoken: 'x ya mraba jumlisha mbili x sawa na tano',
      lang: 'sw',
    });
    assert.equal(r.j.src, 'x^2 + 2x = 5');
    r = await post(call, tr, sid, '/math/graph-check', { fns: ['x^2', '2*y', 'sin(x'] });
    assert.equal(r.j.ok, false);
    assert.equal(r.j.errors[0], null);
    assert.match(r.j.errors[1], /Unknown name/);
    assert.ok(r.j.errors[2]);
    r = await post(call, tr, sid, '/math/analyse', { fn: 'x^2 - 4x + 3', xmin: -5, xmax: 8 });
    assert.deepEqual(r.j.roots, [1, 3]);
    assert.equal(r.j.yIntercept, 3);
    assert.deepEqual(r.j.minimum, [2, -1]);
    assert.equal((await post(call, tr, sid, '/math/analyse', { fn: 'x^^', xmin: 0, xmax: 1 })).s, 422);
    r = await post(call, tr, sid, '/math/fit', {
      pts: [
        [1, 2],
        [2, 4],
        [3, 6],
      ],
    });
    assert.equal(r.j.m, 2);
  });
});

test('dictation record: kept in order, hidden from learners until released', async () => {
  await withServer(async (ctx, call) => {
    const sid = makeLive(ctx, ['ST001']).session.id;
    const tr = tokenFor(ctx, 'TR001'),
      st = tokenFor(ctx, 'ST001');
    await post(call, tr, sid, '/dictation', { text: 'Photosynthesis', how: 'text' });
    await post(call, tr, sid, '/dictation', { text: 'x^2 + 1', how: 'formula' });
    assert.equal((await call(st, 'GET', `${B(sid)}/dictation`)).s, 403);
    assert.equal((await call(tr, 'GET', `${B(sid)}/dictation`)).j.lines.length, 2);
    await call(tr, 'PUT', `${B(sid)}/dictation/release`, { released: true });
    assert.equal((await call(st, 'GET', `${B(sid)}/dictation`)).j.lines[0].text, 'Photosynthesis');
    assert.equal((await post(call, st, sid, '/dictation', { text: 'x' })).s, 403);
  });
});

test('library: save a page, insert it again with fresh ids; it is private to its owner', async () => {
  await withServer(async (ctx, call) => {
    const sid = makeLive(ctx, ['ST001']).session.id;
    const tr = tokenFor(ctx, 'TR001');
    await post(call, tr, sid, '/board/ops', {
      page: 'p1',
      ops: [
        { t: 'add', o: { id: 'a', k: 'rect', x1: 0, y1: 0, x2: 100, y2: 50 } },
        { t: 'add', o: { id: 'b', k: 'text', x: 5, y: 40, text: 'Unit 1' } },
      ],
    });
    let r = await post(call, tr, sid, '/library', { name: 'Unit 1 opener', page: 'p1' });
    assert.equal(r.s, 201);
    const id = r.j.id;
    r = await post(call, tr, sid, `/library/${id}/insert`, { page: 'p1', x: 400, y: 300 });
    assert.equal(r.s, 201);
    const board = (await call(tr, 'GET', `${B(sid)}/board`)).j;
    assert.equal(board.objects.length, 4);
    assert.equal(new Set(board.objects.map(o => o.id)).size, 4);
    assert.equal(
      (await call(tokenFor(ctx, 'TR002'), 'GET', `/api/v1/l4/library/${id}`)).s,
      404,
      'another trainer cannot read it',
    );
    assert.equal((await call(tr, 'GET', '/api/v1/l4/library')).j.items.length, 1);
    assert.equal((await call(tr, 'DELETE', `/api/v1/l4/library/${id}`)).s, 200);
  });
});

test('export: a real PDF with the page content, learner switch, trainer notes absent', async () => {
  await withServer(async (ctx, call) => {
    const sid = makeLive(ctx, ['ST001']).session.id;
    const tr = tokenFor(ctx, 'TR001'),
      st = tokenFor(ctx, 'ST001');
    await post(call, tr, sid, '/board/ops', {
      page: 'p1',
      ops: [
        { t: 'add', o: { id: 'e', k: 'eq', src: 'x^2+1', x: 400, y: 200 } },
        { t: 'add', o: { id: 'g', k: 'solid', shape: 'cube', dims: { a: 3 }, x: 200, y: 300 } },
      ],
    });
    await call(tr, 'PATCH', `${B(sid)}/pages/p1`, { notes: 'SECRET NOTE' });
    const get = (tok, q) =>
      fetch(`http://127.0.0.1:${ctx.port}${B(sid)}/export${q}`, {
        headers: { authorization: 'Bearer ' + tok },
      });
    let res = await get(st, '?format=pdf&page=all');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
    assert.ok(!buf.toString('latin1').includes('SECRET NOTE'));
    res = await get(tr, '?format=svg&page=p1');
    const svg = await res.text();
    assert.match(svg, /<svg/);
    assert.ok(!svg.includes('SECRET NOTE'));
    await call(tr, 'PUT', `${B(sid)}/export/allow`, { learners: false });
    assert.equal((await get(st, '?format=pdf')).status, 403);
    assert.equal((await get(tr, '?format=pdf')).status, 200);
  });
});

test('timer: the server owns the end time; pause, resume and add time keep it consistent', async () => {
  await withServer(async (ctx, call) => {
    const sid = makeLive(ctx, ['ST001']).session.id;
    const tr = tokenFor(ctx, 'TR001');
    let r = await post(call, tr, sid, '/timer', {
      page: 'p1',
      action: 'start',
      seconds: 300,
      label: 'Group task',
    });
    assert.equal(r.s, 200, JSON.stringify(r.j));
    const id = r.j.id;
    assert.ok(Math.abs(r.j.ends - r.j.now - 300000) < 50);
    r = await post(call, tr, sid, '/timer', { page: 'p1', action: 'pause', id });
    assert.equal(r.j.paused, true);
    const left = ctx.sstate(sid, 'wb').pages[0].ops.at(-1).p.left;
    assert.ok(left >= 299 && left <= 300);
    r = await post(call, tr, sid, '/timer', { page: 'p1', action: 'add', id, seconds: 60 });
    r = await post(call, tr, sid, '/timer', { page: 'p1', action: 'resume', id });
    assert.ok(r.j.ends - r.j.now >= 359000 && r.j.ends - r.j.now <= 361000);
    assert.equal(
      (await post(call, tokenFor(ctx, 'ST001'), sid, '/timer', { page: 'p1', action: 'start', seconds: 5 }))
        .s,
      403,
    );
    assert.equal((await post(call, tr, sid, '/timer', { page: 'p1', action: 'remove', id })).s, 200);
    assert.equal((await call(tr, 'GET', `${B(sid)}/board`)).j.objects.length, 0);
  });
});

test('roster: fair picker never repeats until everyone has had a turn; groups are even and avoid earlier pairs', () => {
  const people = ['a', 'b', 'c', 'd', 'e'].map(x => ({ userId: x, name: x }));
  let picked = [];
  const seen = [];
  for (let i = 0; i < 5; i++) {
    const r = pickFair(people, picked, 1);
    seen.push(r.picks[0].userId);
    picked = r.used;
  }
  assert.equal(new Set(seen).size, 5, 'five picks, five different people');
  const sixth = pickFair(people, picked, 1);
  assert.equal(sixth.picks.length, 1, 'a new round starts when the old one is complete');
  const ppl = Array.from({ length: 10 }, (_, i) => ({ userId: 'u' + i, name: 'U' + i }));
  const g1 = makeGroups(ppl, { size: 3 });
  assert.deepEqual(g1.groups.map(g => g.length).sort(), [2, 2, 3, 3]);
  const hist = [g1.groups.map(g => g.map(p => p.userId))];
  const g2 = makeGroups(ppl, { size: 3 }, hist);
  assert.equal(g2.repeatedPairs, 0, 'a second grouping can avoid every earlier pair');
});

test('roster server: picks come from the learners present; groups can be written as a table', async () => {
  await withServer(async (ctx, call) => {
    const sid = makeLive(ctx, ['ST001', 'ST002', 'ST003', 'ST004']).session.id;
    const tr = tokenFor(ctx, 'TR001');
    const names = new Set();
    for (let i = 0; i < 4; i++)
      names.add((await post(call, tr, sid, '/roster/pick', { n: 1 })).j.picks[0].userId);
    assert.equal(names.size, 4);
    const g = await post(call, tr, sid, '/roster/groups', {
      count: 2,
      write: true,
      page: 'p1',
      names: ['Red', 'Blue'],
    });
    assert.equal(g.j.groups.length, 2);
    const t = (await call(tr, 'GET', `${B(sid)}/board`)).j.objects.find(o => o.k === 'table');
    assert.equal(t.cols, 2);
    assert.equal(t.cells[0], 'Red');
    assert.equal((await post(call, tokenFor(ctx, 'ST001'), sid, '/roster/pick', {})).s, 403);
  });
});

test('turns: a learner asks, the trainer grants for a time, the right is real and ends', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001', 'ST002']);
    const sid = live.session.id;
    const tr = tokenFor(ctx, 'TR001'),
      st = tokenFor(ctx, 'ST001');
    const uid = ctx.db.t('users').find(u => u.externalId === 'ST001').id;
    const rect = { t: 'add', o: { id: 'q1', k: 'rect', x1: 0, y1: 0, x2: 10, y2: 10 } };
    assert.equal((await post(call, st, sid, '/board/ops', { page: 'p1', ops: [rect] })).s, 403);
    assert.equal((await post(call, st, sid, '/turn/request', {})).j.queued, true);
    assert.equal((await call(tr, 'GET', `${B(sid)}/turn`)).j.queue.length, 1);
    assert.equal((await post(call, tr, sid, '/turn/grant', { userId: uid, seconds: 600 })).s, 200);
    assert.equal((await call(tr, 'GET', `${B(sid)}/turn`)).j.queue.length, 0);
    assert.equal((await post(call, st, sid, '/board/ops', { page: 'p1', ops: [rect] })).s, 200);
    await post(call, tr, sid, '/turn/revoke', { userId: uid });
    assert.equal(
      (
        await post(call, st, sid, '/board/ops', {
          page: 'p1',
          ops: [{ t: 'add', o: { id: 'q2', k: 'rect', x1: 0, y1: 0, x2: 5, y2: 5 } }],
        })
      ).s,
      403,
    );
    assert.equal((await post(call, st, sid, '/turn/grant', { userId: uid, seconds: 60 })).s, 403);
  });
});

test('sticky notes: the trainer approves (everyone then sees it) or rejects', async () => {
  await withServer(async (ctx, call) => {
    const sid = makeLive(ctx, ['ST001', 'ST002']).session.id;
    const tr = tokenFor(ctx, 'TR001'),
      s1 = tokenFor(ctx, 'ST001'),
      s2 = tokenFor(ctx, 'ST002');
    await post(call, s1, sid, '/board/ops', {
      page: 'p1',
      ops: [
        { t: 'add', o: { id: 'n1', k: 'sticky', x: 1, y: 1, text: 'A' } },
        { t: 'add', o: { id: 'n2', k: 'sticky', x: 9, y: 9, text: 'B' } },
      ],
    });
    assert.equal((await post(call, tr, sid, '/sticky/n1/approve', { page: 'p1' })).j.approved, true);
    assert.equal((await post(call, tr, sid, '/sticky/n2/reject', { page: 'p1' })).j.removed, true);
    const seen = (await call(s2, 'GET', `${B(sid)}/board`)).j.objects;
    assert.deepEqual(
      seen.map(o => o.id),
      ['n1'],
    );
    assert.equal(seen[0].state, undefined);
    assert.equal((await post(call, s1, sid, '/sticky/n1/approve', { page: 'p1' })).s, 403);
  });
});

test('live relay: only the trainer sends laser, spotlight and view; drag previews only for objects you may move; bad numbers refused', async () => {
  await withServer(async (ctx, call) => {
    const sid = makeLive(ctx, ['ST001']).session.id;
    const tr = tokenFor(ctx, 'TR001'),
      st = tokenFor(ctx, 'ST001');
    assert.equal(
      (
        await post(call, tr, sid, '/live', {
          type: 'laser',
          page: 'p1',
          pts: [
            [1, 2],
            [3, 4],
          ],
        })
      ).s,
      200,
    );
    assert.equal((await post(call, st, sid, '/live', { type: 'laser', page: 'p1', pts: [[1, 2]] })).s, 403);
    assert.equal((await post(call, tr, sid, '/live', { type: 'laser', page: 'p1', pts: [[1e9, 2]] })).s, 400);
    assert.equal(
      (await post(call, tr, sid, '/live', { type: 'view', page: 'p1', x: 10, y: 20, z: 2 })).s,
      200,
    );
    assert.deepEqual((await call(st, 'GET', `${B(sid)}/live/state`)).j.view, {
      x: 10,
      y: 20,
      z: 2,
      page: 'p1',
    });
    assert.equal(
      (await post(call, tr, sid, '/live', { type: 'spot', page: 'p1', x: 0, y: 0, w: 200, h: 100 })).s,
      200,
    );
    await post(call, tr, sid, '/board/ops', {
      page: 'p1',
      ops: [{ t: 'add', o: { id: 'm', k: 'rect', x1: 0, y1: 0, x2: 9, y2: 9 } }],
    });
    assert.equal(
      (await post(call, st, sid, '/live', { type: 'drag', page: 'p1', ids: ['m'], dx: 5, dy: 5 })).s,
      403,
    );
    assert.equal(
      (await post(call, tr, sid, '/live', { type: 'drag', page: 'p1', ids: ['m'], dx: 5, dy: 5 })).s,
      200,
    );
  });
});

test('history and snapshots: scrub back, restore an earlier moment, bring back a cleared page', async () => {
  await withServer(async (ctx, call) => {
    const sid = makeLive(ctx, ['ST001']).session.id;
    const tr = tokenFor(ctx, 'TR001');
    const add = id =>
      post(call, tr, sid, '/board/ops', {
        page: 'p1',
        ops: [{ t: 'add', o: { id, k: 'rect', x1: 0, y1: 0, x2: 9, y2: 9 } }],
      });
    await add('a');
    await add('b');
    await add('c');
    const h = (await call(tr, 'GET', `${B(sid)}/history`)).j;
    assert.equal(h.total, 3);
    assert.equal((await call(tr, 'GET', `${B(sid)}/history/scene?i=2`)).j.objects.length, 2);
    const rs = await post(call, tr, sid, '/history/restore', { page: 'p1', upto: 1, name: 'Before b' });
    assert.equal(rs.s, 201);
    assert.equal((await call(tr, 'GET', `${B(sid)}/board?page=${rs.j.page}`)).j.objects.length, 1);
    await call(tr, 'POST', `/api/v1/sessions/${sid}/wb/clear`, { page: 'p1', confirm: 'p1' });
    assert.equal((await call(tr, 'GET', `${B(sid)}/board?page=p1`)).j.objects.length, 0);
    const snaps = (await call(tr, 'GET', `${B(sid)}/snapshots`)).j.snapshots;
    const pre = snaps.find(x => x.reason === 'pre_clear');
    assert.equal(pre.objects, 3);
    await post(call, tr, sid, `/snapshots/${pre.id}/restore`, {});
    assert.equal((await call(tr, 'GET', `${B(sid)}/board?page=p1`)).j.objects.length, 3);
  });
});

test('prefs: kept per person, validated', async () => {
  assert.throws(() => cleanPrefs({ pens: [{ color: 'red', w: 3, kind: 'pen' }] }));
  assert.throws(() => cleanPrefs({ stabiliser: 5 }));
  await withServer(async (ctx, call) => {
    const tr = tokenFor(ctx, 'TR001');
    let r = await call(tr, 'PUT', '/api/v1/l4/prefs', { stabiliser: 0.6, voiceLang: 'sw', palm: false });
    assert.equal(r.j.prefs.voiceLang, 'sw');
    r = await call(tr, 'GET', '/api/v1/l4/prefs');
    assert.equal(r.j.prefs.stabiliser, 0.6);
    assert.equal(r.j.prefs.pens.length, 4, 'defaults fill the rest');
    assert.equal((await call(tr, 'PUT', '/api/v1/l4/prefs', { voiceLang: 'fr' })).s, 400);
  });
});

test('poll to chart: the chart carries the real counts', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001', 'ST002']);
    const sid = live.session.id;
    const tr = tokenFor(ctx, 'TR001');
    const p = ctx.db.t('polls').insert({
      sessionId: sid,
      title: 'Favourite',
      type: 'single',
      status: 'closed',
      options: [
        { id: 'o1', text: 'Red' },
        { id: 'o2', text: 'Blue' },
      ],
    });
    ctx.db.t('poll_responses').insert({ pollId: p.id, userId: 'u1', choices: ['o1'] });
    ctx.db.t('poll_responses').insert({ pollId: p.id, userId: 'u2', choices: ['o1'] });
    ctx.db.t('poll_responses').insert({ pollId: p.id, userId: 'u3', choices: ['o2'] });
    const r = await post(call, tr, sid, '/poll-chart', { pollId: p.id, page: 'p1', type: 'bar' });
    assert.equal(r.s, 201, JSON.stringify(r.j));
    assert.deepEqual(r.j.counts, [2, 1]);
    const c = (await call(tr, 'GET', `${B(sid)}/board`)).j.objects.find(o => o.k === 'chart');
    assert.deepEqual(c.values, [2, 1]);
    assert.deepEqual(c.labels, ['Red', 'Blue']);
  });
});
