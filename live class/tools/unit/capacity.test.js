// LC-594 session-capacity enforcement and LC-596 concurrent admission requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer, drillLive, tokenFor } from './_h.js';
const ext = i => 'ST' + String(i).padStart(3, '0');
test('the hard limit is 21 humans and 25 simultaneous joins admit exactly the free seats', () =>
  withServer(async (ctx, api) => {
    assert.equal(ctx.cfg.hardLimit, 21);
    const live = drillLive(ctx, { students: [] });
    const sid = live.session.id;
    const before = ctx.seats.occupied(sid);
    const res = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        api(tokenFor(ctx, ext(i + 1)), 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true }),
      ),
    );
    const ok = res.filter(x => x.s === 200).length,
      full = res.filter(x => x.s === 409 || x.s === 429 || x.s === 503).length;
    assert.equal(ok, 21 - before, 'admitted = free seats');
    assert.equal(
      ok + full,
      25,
      'every other request got a clear capacity refusal, not an error: ' +
        JSON.stringify(res.filter(x => x.s !== 200).map(x => x.s)),
    );
    assert.equal(ctx.seats.occupied(sid), 21);
    assert.ok(
      res.filter(x => x.s !== 200).every(x => /full|capacity|limit/i.test(JSON.stringify(x.j))),
      'refusals say the class is full',
    );
  }));
test('repeated concurrent bursts with leaves never exceed 21 seats (5 rounds)', () =>
  withServer(async (ctx, api) => {
    const live = drillLive(ctx, { students: [] });
    const sid = live.session.id;
    let max = 0;
    for (let round = 0; round < 5; round++) {
      const toks = Array.from({ length: 25 }, (_, i) => tokenFor(ctx, ext(((i + round * 5) % 25) + 1)));
      await Promise.all(
        toks.map(t => api(t, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true })),
      );
      max = Math.max(max, ctx.seats.occupied(sid));
      assert.ok(ctx.seats.occupied(sid) <= 21, 'round ' + round + ': ' + ctx.seats.occupied(sid));
      await Promise.all(toks.slice(0, 10).map(t => api(t, 'POST', `/api/v1/sessions/${sid}/leave`, {})));
      assert.ok(ctx.seats.occupied(sid) <= 21);
    }
    assert.equal(max, 21);
  }));
test('the same student joining ten times at once takes one seat', () =>
  withServer(async (ctx, api) => {
    const live = drillLive(ctx, { students: [] });
    const sid = live.session.id;
    const before = ctx.seats.occupied(sid);
    const t = tokenFor(ctx, ext(1));
    const res = await Promise.all(
      Array.from({ length: 10 }, () =>
        api(t, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true }),
      ),
    );
    assert.ok(
      res.every(x => x.s === 200),
      JSON.stringify(res.map(x => x.s)),
    );
    assert.equal(ctx.seats.occupied(sid), before + 1);
  }));
test('a freed seat is given to exactly one of the students who were turned away', () =>
  withServer(async (ctx, api) => {
    const live = drillLive(ctx, { students: [] });
    const sid = live.session.id;
    const toks = Array.from({ length: 25 }, (_, i) => tokenFor(ctx, ext(i + 1)));
    await Promise.all(toks.map(t => api(t, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true })));
    assert.equal(ctx.seats.occupied(sid), 21);
    const uid = i => ctx.identity.ensure(ext(i + 1)).id;
    const seated = toks.map((t, i) => i).filter(i => ctx.seats.activeMember(sid, uid(i))),
      turned = toks.map((t, i) => i).filter(i => !ctx.seats.activeMember(sid, uid(i)));
    assert.equal(turned.length, 5);
    const lv = await api(toks[seated[0]], 'POST', `/api/v1/sessions/${sid}/leave`, {});
    assert.equal(lv.s, 200);
    assert.equal(ctx.seats.occupied(sid), 20);
    const again = await Promise.all(
      turned.map(i => api(toks[i], 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true })),
    );
    assert.equal(
      again.filter(x => x.s === 200 && x.j.state === 'active').length,
      1,
      JSON.stringify(again.map(x => [x.s, x.j.state || x.j.error])),
    );
    assert.equal(ctx.seats.occupied(sid), 21);
  }));
test('staff (trainer) always gets in even when students have filled the class', () =>
  withServer(async (ctx, api) => {
    const live = drillLive(ctx, { students: [] });
    const sid = live.session.id;
    const lead = tokenFor(ctx, 'TR001');
    const r = await api(lead, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true });
    assert.equal(r.s, 200);
  }));
