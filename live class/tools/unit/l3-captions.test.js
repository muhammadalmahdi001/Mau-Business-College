// L3-001: the caption console. Server side runs against a real booted server; the feed logic is tested directly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer, makeLive, tokenFor } from './_h.js';
import { cleanLine, seatIsFree, SEAT_TIMEOUT_MS } from '../../src/services/l3/l3-001-caption-console.js';
import {
  tidy,
  splitLines,
  createFeed,
  createSendQueue,
  recogniserProblem,
} from '../../frontend/js/learn/lib/caption-feed.js';
import { createCaptionBuffer } from '../../frontend/js/learn/lib/caption-buffer.js';

test('tidy fixes spacing and the first capital, and never changes words', () => {
  assert.equal(tidy('  hello   ,world ! '), 'Hello, world!');
  assert.equal(tidy('uhm  karibuni darasani'), 'Uhm karibuni darasani');
  assert.equal(tidy(''), '');
});

test('splitLines cuts at a sentence end, then a comma, then a space, and keeps every word', () => {
  const text =
    'The first sentence is here. The second sentence is a little longer, with a comma in the middle of it, and then it goes on.';
  const lines = splitLines(text, 50);
  assert.ok(
    lines.every(l => l.length <= 50),
    JSON.stringify(lines),
  );
  assert.equal(lines.join(' ').replace(/\s+/g, ' '), text);
  assert.equal(
    splitLines('x'.repeat(200), 60).every(l => l.length <= 60),
    true,
  );
});

test('feed holds an unfinished sentence, sends it after a pause, and drops a repeated phrase', () => {
  let t = 0;
  const f = createFeed({ now: () => t, flushMs: 1600 });
  assert.deepEqual(f.pushFinal('today we look at'), []);
  t = 1000;
  assert.deepEqual(f.tick(), [], 'not yet: the pause is too short');
  t = 1700;
  assert.deepEqual(
    f.tick().map(x => x.text),
    ['Today we look at'],
  );
  const a = f.pushFinal('Next is unit two. and then');
  assert.deepEqual(
    a.map(x => x.text),
    ['Next is unit two.'],
  );
  assert.equal(f.pending(), 'and then');
  assert.deepEqual(
    f.pushLine('ok').map(x => x.text),
    ['Ok'],
    'Enter always sends what was typed',
  );
  assert.equal(f.pending(), 'and then', 'a typed line does not flush the speech in progress');
  f.flush();
  assert.deepEqual(
    f.pushFinal('Next is unit two.').map(x => x.text),
    ['Next is unit two.'],
  );
  assert.deepEqual(f.pushFinal('Next is unit two.'), [], 'a phrase the recogniser repeated is dropped');
});

test('feed sequence numbers only go up', () => {
  const f = createFeed();
  const seqs = [...f.pushLine('one'), ...f.pushLine('two'), ...f.pushLine('three')].map(x => x.seq);
  assert.deepEqual(seqs, [1, 2, 3]);
});

test('send queue keeps lines until they are confirmed', () => {
  const q = createSendQueue();
  q.add([{ seq: 1 }, { seq: 2 }, { seq: 3 }]);
  assert.equal(q.size(), 3);
  q.done(q.next(2));
  assert.deepEqual(q.next(5), [{ seq: 3 }]);
});

test('recogniser problems become sentences, and silence is not a problem', () => {
  assert.equal(recogniserProblem('no-speech'), null);
  assert.match(recogniserProblem('not-allowed'), /microphone/);
  assert.match(recogniserProblem('network'), /connection/);
  assert.ok(recogniserProblem('something-new'));
});

test('caption buffer applies a correction to the history', () => {
  const b = createCaptionBuffer();
  b.push({ id: 'a1', text: 'welcome to the clas' });
  assert.equal(b.fix('a1', 'Welcome to the class'), true);
  assert.equal(b.history()[0].text, 'Welcome to the class');
  assert.equal(b.fix('missing', 'x'), false);
});

test('server: cleanLine and seat timing', () => {
  assert.equal(cleanLine('  a\u0007b \n c '), 'a b c');
  assert.equal(cleanLine('x'.repeat(500)).length, 300);
  const now = 1_000_000;
  assert.equal(seatIsFree(null, now), true);
  assert.equal(seatIsFree({ active: true, lastSeenAt: now - 1000 }, now), false);
  assert.equal(seatIsFree({ active: true, lastSeenAt: now - SEAT_TIMEOUT_MS - 1 }, now), true);
  assert.equal(seatIsFree({ active: false, lastSeenAt: now }, now), true);
});

test('server: seat, batched lines, retries, corrections, learner access and phrases', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001', 'ST002']);
    const sid = live.session.id;
    const base = `/api/v1/sessions/${sid}/l3/captions`;
    const trainer = tokenFor(ctx, 'TR001');
    const learner = tokenFor(ctx, 'ST001');

    // learners cannot make captions
    assert.equal((await call(learner, 'POST', `${base}/start`, { source: 'typist', lang: 'en' })).s, 403);
    // no seat yet: lines are refused
    assert.equal(
      (await call(trainer, 'POST', `${base}/lines`, { lines: [{ text: 'hi', seq: 1 }] })).j.error,
      'no_seat',
    );

    const seat = await call(trainer, 'POST', `${base}/start`, { source: 'typist', lang: 'en' });
    assert.equal(seat.s, 200);
    assert.equal(seat.j.active, true);

    const first = await call(trainer, 'POST', `${base}/lines`, {
      lines: [
        { text: 'Welcome everyone.', seq: 1 },
        { text: 'Today is unit two.', seq: 2 },
      ],
    });
    assert.equal(first.j.saved.length, 2);
    // the same batch again (a retry after a lost reply) stores nothing new
    const again = await call(trainer, 'POST', `${base}/lines`, {
      lines: [
        { text: 'Welcome everyone.', seq: 1 },
        { text: 'Today is unit two.', seq: 2 },
        { text: 'New line.', seq: 3 },
      ],
    });
    assert.equal(again.j.duplicates, 2);
    assert.equal(again.j.saved.length, 1);

    // the learner sees the lines through the existing recent-lines route and the seat status
    const recent = await call(learner, 'GET', `/api/v1/sessions/${sid}/b3/captions/recent`);
    assert.equal(recent.j.lines.length, 3);
    const st = await call(learner, 'GET', `${base}/status`);
    assert.equal(st.j.active, true);
    assert.equal(st.j.source, 'typist');
    assert.equal(st.j.lines, 3);

    // a correction replaces the text and keeps the first version
    const id = first.j.saved[0].id;
    assert.equal((await call(trainer, 'POST', `${base}/fix`, { id, text: 'Welcome, everyone.' })).s, 200);
    const row = ctx.db.t('b3_caption_lines').get(id);
    assert.equal(row.text, 'Welcome, everyone.');
    assert.equal(row.original, 'Welcome everyone.');
    assert.equal((await call(learner, 'POST', `${base}/fix`, { id, text: 'x' })).s, 403);

    // a second staff member cannot take an active seat without saying so
    ctx.db
      .t('l3_caption_seat')
      .all()
      .forEach(x =>
        ctx.db.t('l3_caption_seat').update(x.id, { userId: 'someone-else', lastSeenAt: Date.now() }),
      );
    const clash = await call(trainer, 'POST', `${base}/start`, { source: 'speech', lang: 'sw' });
    assert.equal(clash.s, 409);
    assert.equal(clash.j.error, 'captioner_active');
    const take = await call(trainer, 'POST', `${base}/start`, {
      source: 'speech',
      lang: 'sw',
      takeover: true,
    });
    assert.equal(take.j.lang, 'sw');

    // too many lines in a short time are refused
    const flood = Array.from({ length: 20 }, (_, i) => ({ text: 'line ' + i, seq: 100 + i }));
    assert.equal((await call(trainer, 'POST', `${base}/lines`, { lines: flood })).s, 200);
    const flood2 = await call(trainer, 'POST', `${base}/lines`, {
      lines: flood.map(x => ({ ...x, seq: x.seq + 100 })),
    });
    assert.equal(flood2.s, 429);

    // personal phrase bank
    assert.deepEqual((await call(trainer, 'GET', '/api/v1/l3/captions/phrases')).j.phrases, []);
    const put = await call(trainer, 'PUT', '/api/v1/l3/captions/phrases', {
      phrases: ['Please open page 12', 'Please open page 12', 'Break for ten minutes'],
    });
    assert.deepEqual(put.j.phrases, ['Please open page 12', 'Break for ten minutes']);
    assert.equal((await call(learner, 'GET', '/api/v1/l3/captions/phrases')).s, 403);

    // the lines feed the existing replay compiler through the same table
    const lines = ctx.db.t('b3_caption_lines').where(x => x.sessionId === sid);
    assert.ok(lines.every(x => typeof x.tRel === 'number' && x.source));

    // stop frees the seat
    assert.equal((await call(trainer, 'POST', `${base}/stop`, {})).j.active, false);
  });
});
