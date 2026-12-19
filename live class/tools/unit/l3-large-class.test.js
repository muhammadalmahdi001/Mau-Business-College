// L3-002: classes above 21. Pure rules first, then a real server with the media server "configured" (settings only:
// no media server runs here) so the seat limit, policy validation, grants and the browser security policy are checked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer, makeLive, tokenFor } from './_h.js';
import {
  parseStreamId,
  embedUrl,
  ceilingFor,
  filterSources,
  transportFor,
} from '../../src/services/l3/l3-002-large-class.js';

const base = { hardLimit: 21, largeMax: 70, sfuConfigured: true, youtubeMode: true, streamId: 'dQw4w9WgXcQ' };

test('parseStreamId accepts the usual YouTube links and a bare id, and nothing else', () => {
  const id = 'dQw4w9WgXcQ';
  for (const u of [
    id,
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?t=5`,
    `https://www.youtube.com/live/${id}`,
    `https://m.youtube.com/watch?v=${id}&feature=share`,
    `https://www.youtube-nocookie.com/embed/${id}`,
  ])
    assert.equal(parseStreamId(u), id, u);
  for (const bad of [
    '',
    'not a link',
    'https://evil.example/watch?v=' + id,
    'https://youtube.com.evil.example/watch?v=' + id,
    'javascript:alert(1)',
    'https://www.youtube.com/watch?v=short',
  ])
    assert.equal(parseStreamId(bad), null, bad);
});

test('the embed address is the privacy-enhanced player', () => {
  assert.match(embedUrl('dQw4w9WgXcQ'), /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/);
});

test('seat ceiling by tier', () => {
  assert.deepEqual(ceilingFor({ ...base, tier: 'interactive' }), { ceiling: 21, ok: true });
  assert.deepEqual(ceilingFor({ ...base, tier: 'large' }), { ceiling: 70, ok: true });
  assert.equal(
    ceilingFor({ ...base, tier: 'large', sfuConfigured: false }).why,
    'large_class_needs_media_server',
  );
  assert.equal(
    ceilingFor({ ...base, tier: 'large', sfuConfigured: false }).ceiling,
    21,
    'never above 21 without a media server',
  );
  assert.equal(ceilingFor({ ...base, tier: 'broadcast', youtubeMode: false }).why, 'broadcast_not_enabled');
  assert.equal(ceilingFor({ ...base, tier: 'broadcast', streamId: '' }).why, 'broadcast_needs_stream');
  assert.equal(ceilingFor({ ...base, tier: 'broadcast' }).ceiling, 70);
  assert.equal(ceilingFor({ ...base, tier: 'nonsense' }).ok, false);
});

test('learners in a large class publish no video; staff and other tiers are untouched', () => {
  const all = ['microphone', 'camera', 'screen_share'];
  assert.deepEqual(filterSources(all, 'large', 'student'), ['microphone']);
  assert.deepEqual(filterSources(all, 'large', 'lead'), all);
  assert.deepEqual(filterSources(all, 'interactive', 'student'), all);
});

test('a large class never falls back to the mesh', () => {
  assert.equal(transportFor({ tier: 'large', effective: 'sfu' }).transport, 'sfu');
  const down = transportFor({ tier: 'large', effective: 'mesh' });
  assert.equal(down.transport, 'unavailable');
  assert.equal(down.canMesh, false);
  assert.equal(transportFor({ tier: 'interactive', effective: 'mesh' }).canMesh, true);
  assert.equal(transportFor({ tier: 'broadcast', effective: 'mesh' }).transport, 'stream');
});

const setMedia = ctx => {
  process.env.LC_SFU_KEY = 'devkey';
  process.env.LC_SFU_SECRET = 'devsecret-devsecret-devsecret-12345';
  const kv = ctx.db.t('kv');
  const v = { mode: 'sfu', sfuUrl: 'wss://media.example.org' };
  kv.get('b9:media') ? kv.update('b9:media', { v }) : kv.insert({ id: 'b9:media', v });
};

test('server: policy needs a media server for more than 21, then allows up to the large limit', async () => {
  await withServer(async (ctx, call) => {
    const trainer = tokenFor(ctx, 'TR001');
    let slot = 0;
    const body = tier => ({
      title: 'Big lecture',
      cohortId: 'C2026-ICT',
      startAt: Date.now() + 3600000 + 4 * 3600000 * ++slot,
      endAt: Date.now() + 7200000 + 4 * 3600000 * slot,
      policy: { mediaTier: tier, maxParticipants: 60 },
    });
    const no = await call(trainer, 'POST', '/api/v1/classes', body('large'));
    assert.equal(no.s, 400);
    assert.equal(no.j.error, 'large_class_needs_media_server');
    const interactive = await call(trainer, 'POST', '/api/v1/classes', body('interactive'));
    assert.equal(interactive.s < 300, true, JSON.stringify(interactive.j));
    assert.equal(
      ctx.db
        .t('classes')
        .all()
        .find(c => c.title === 'Big lecture').policy.maxParticipants,
      21,
      'interactive stays at the hard limit',
    );

    setMedia(ctx);
    const yes = await call(trainer, 'POST', '/api/v1/classes', { ...body('large'), title: 'Big lecture 2' });
    assert.equal(yes.s < 300, true, JSON.stringify(yes.j));
    const cls = ctx.db
      .t('classes')
      .all()
      .find(c => c.title === 'Big lecture 2');
    assert.equal(cls.policy.mediaTier, 'large');
    assert.equal(cls.policy.maxParticipants, 60);
    assert.equal(ctx.seats.limit(cls), 60);
    const tooMany = await call(trainer, 'POST', '/api/v1/classes', {
      ...body('large'),
      title: 'Huge',
      policy: { mediaTier: 'large', maxParticipants: 500 },
    });
    assert.equal(
      ctx.db
        .t('classes')
        .all()
        .find(c => c.title === 'Huge').policy.maxParticipants,
      70,
      'capped at the large-class limit',
    );
    assert.equal(tooMany.s < 300, true);
  });
});

test('server: 22 people can be seated in a large class and not in an interactive one', async () => {
  await withServer(async (ctx, call) => {
    setMedia(ctx);
    const live = makeLive(ctx, ['ST001']);
    const cls = ctx.db.t('classes').get(live.session.classId);
    const sid = live.session.id;
    const mk = i =>
      ctx.db.t('users').insert({ externalId: 'X' + i, name: 'Learner ' + i, role: 'student', active: true });
    const fill = n => {
      for (let i = 0; i < n; i++)
        ctx.seats.admit(live.session, ctx.db.t('classes').get(cls.id), mk(i + Math.random()), 'student');
    };
    // interactive: the 22nd seat is refused
    const occ = ctx.seats.occupied(sid);
    fill(21 - occ);
    assert.throws(
      () => fill(1),
      e => e.status === 409 || /session_full/.test(e.message),
    );
    // switch the class to large: more seats are allowed
    ctx.db
      .t('classes')
      .update(cls.id, { policy: { ...cls.policy, mediaTier: 'large', maxParticipants: 40 } });
    fill(5);
    assert.equal(ctx.seats.occupied(sid), 26);
    const t = tokenFor(ctx, 'TR001');
    const seats = await call(t, 'GET', `/api/v1/sessions/${sid}/seats`);
    assert.equal(seats.j.limit, 40);
    assert.equal(seats.j.tier, 'large');
    assert.equal(seats.j.hardLimit, 21);
  });
});

test('server: media plan, no mesh for a large class when the media server is not effective', async () => {
  await withServer(async (ctx, call) => {
    setMedia(ctx);
    const live = makeLive(ctx, ['ST001']);
    const cls = ctx.db.t('classes').get(live.session.classId);
    ctx.db
      .t('classes')
      .update(cls.id, { policy: { ...cls.policy, mediaTier: 'large', maxParticipants: 50 } });
    const st = tokenFor(ctx, 'ST001');
    const plan = await call(st, 'GET', `/api/v1/sessions/${live.session.id}/l3/media-plan`);
    assert.equal(plan.j.tier, 'large');
    assert.equal(plan.j.learnerVideo, false);
    assert.equal(plan.j.canMesh, false);
    assert.equal(plan.j.limit, 50);
    // nothing probed the media server in this test, so it is not "effective": the class must say unavailable, not mesh
    ctx.b10.mediaEffective = () => ({ effective: 'mesh' });
    assert.equal(
      (await call(st, 'GET', `/api/v1/sessions/${live.session.id}/l3/media-plan`)).j.transport,
      'unavailable',
    );
    ctx.b10.mediaEffective = () => ({ effective: 'sfu' });
    assert.equal(
      (await call(st, 'GET', `/api/v1/sessions/${live.session.id}/l3/media-plan`)).j.transport,
      'sfu',
    );
    const opts = await call(tokenFor(ctx, 'TR001'), 'GET', '/api/v1/l3/large-class/options');
    assert.equal(opts.j.tiers.find(x => x.tier === 'large').available, true);
    assert.equal(
      opts.j.tiers.find(x => x.tier === 'broadcast').available,
      false,
      'YouTube mode is off until the operator turns it on',
    );
    assert.equal((await call(st, 'GET', '/api/v1/l3/large-class/options')).s, 403);
  });
});

test('server: broadcast class embeds the stream and counts who is watching', async () => {
  process.env.LC_YOUTUBE_MODE = '1';
  try {
    await withServer(async (ctx, call) => {
      const live = makeLive(ctx, ['ST001', 'ST002']);
      const cls = ctx.db.t('classes').get(live.session.classId);
      const sid = live.session.id;
      const st = tokenFor(ctx, 'ST001');
      const tr = tokenFor(ctx, 'TR001');
      assert.equal(
        (await call(st, 'POST', `/api/v1/sessions/${sid}/l3/stream/watching`, {})).j.error,
        'not_a_broadcast_class',
      );
      ctx.db.t('classes').update(cls.id, {
        policy: { ...cls.policy, mediaTier: 'broadcast', maxParticipants: 70, streamId: 'dQw4w9WgXcQ' },
      });
      const plan = await call(st, 'GET', `/api/v1/sessions/${sid}/l3/media-plan`);
      assert.equal(plan.j.transport, 'stream');
      assert.match(plan.j.stream.embed, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
      await call(st, 'POST', `/api/v1/sessions/${sid}/l3/stream/watching`, { playing: true });
      await call(tokenFor(ctx, 'ST002'), 'POST', `/api/v1/sessions/${sid}/l3/stream/watching`, {
        playing: false,
      });
      const w = await call(tr, 'GET', `/api/v1/sessions/${sid}/l3/stream/watching`);
      assert.equal(w.j.watching, 1);
      assert.equal(w.j.paused, 1);
      assert.equal((await call(st, 'GET', `/api/v1/sessions/${sid}/l3/stream/watching`)).s, 403);
      // the page may frame the stream only because the operator turned the mode on
      const r = await call(tr, 'GET', '/api/v1/l3/large-class/options');
      assert.match(
        r.h.get('content-security-policy'),
        /frame-src 'self' blob: https:\/\/www\.youtube-nocookie\.com/,
      );
    });
  } finally {
    delete process.env.LC_YOUTUBE_MODE;
  }
});

test('server: the security policy lets the page reach the configured media server and nothing more', async () => {
  await withServer(async (ctx, call) => {
    const tr = tokenFor(ctx, 'TR001');
    const before = (await call(tr, 'GET', '/api/v1/l3/large-class/options')).h.get('content-security-policy');
    assert.match(before, /connect-src 'self';/);
    assert.doesNotMatch(before, /youtube/);
    setMedia(ctx);
    const after = (await call(tr, 'GET', '/api/v1/l3/large-class/options')).h.get('content-security-policy');
    assert.match(after, /connect-src 'self' https:\/\/media\.example\.org wss:\/\/media\.example\.org;/);
  });
});
