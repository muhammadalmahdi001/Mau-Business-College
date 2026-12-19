// Network test: the bounded backend endpoints (L2-010) and the quality maths behind the verdict.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer, tokenFor } from './_h.js';
import { makeLimiter, cleanReport } from '../../src/services/l2/l2-010-network-test.js';
import * as N from '../../frontend/js/learn/lib/net-quality.js';

test('L2-010 ping and download are bounded and need sign-in', () =>
  withServer(async (ctx, api) => {
    let r = await api(null, 'GET', '/api/v1/learner/net/ping');
    assert.equal(r.s, 401);
    const tok = tokenFor(ctx, 'ST001');
    r = await api(tok, 'GET', '/api/v1/learner/net/ping');
    assert.equal(r.s, 200);
    assert.ok(Math.abs(r.j.t - Date.now()) < 5000);
    r = await api(tok, 'GET', '/api/v1/learner/net/download?kb=8');
    assert.equal(r.j.kb, 8);
    assert.equal(r.j.pad.length, 8 * 1024 - 20);
    r = await api(tok, 'GET', '/api/v1/learner/net/download?kb=99999');
    assert.equal(r.j.kb, 512, 'capped at 512 KB');
    r = await api(tok, 'GET', '/api/v1/learner/net/download?kb=abc');
    assert.equal(r.j.kb, 64, 'default size when the value is not a number');
  }));

test('L2-010 upload sink counts bytes and refuses oversize bodies', () =>
  withServer(async (ctx, api) => {
    const tok = tokenFor(ctx, 'ST001');
    let r = await api(tok, 'POST', '/api/v1/learner/net/upload', { pad: 'y'.repeat(1000) });
    assert.equal(r.j.received, 1000);
    r = await api(tok, 'POST', '/api/v1/learner/net/upload', { pad: 'y'.repeat(256 * 1024 + 1) });
    assert.equal(r.s, 413);
    r = await api(tok, 'POST', '/api/v1/learner/net/upload', {});
    assert.equal(r.j.received, 0);
  }));

test('L2-010 results are saved per learner, newest first, and only twenty are kept', () =>
  withServer(async (ctx, api) => {
    const a = tokenFor(ctx, 'ST001');
    const b = tokenFor(ctx, 'ST002');
    let r = await api(a, 'POST', '/api/v1/learner/net/report', { downKbps: 5000 });
    assert.equal(r.s, 400, 'rttMs is required');
    for (let i = 0; i < 23; i++) {
      r = await api(a, 'POST', '/api/v1/learner/net/report', {
        rttMs: 100 + i,
        jitterMs: 5,
        downKbps: 3000,
        upKbps: 800,
        verdict: 'good',
        effectiveType: '4g',
        candidates: { host: true, srflx: true },
      });
      assert.equal(r.s, 200);
    }
    r = await api(a, 'GET', '/api/v1/learner/net/history');
    assert.equal(r.j.results.length, 20);
    assert.equal(r.j.results[0].rttMs, 122, 'newest first');
    assert.equal(r.j.results[0].candidates.srflx, true);
    r = await api(b, 'GET', '/api/v1/learner/net/history');
    assert.equal(r.j.results.length, 0, 'another learner sees none of it');
  }));

test('L2-010 ice endpoint states whether a relay exists without handing out credentials', () =>
  withServer(async (ctx, api) => {
    const r = await api(tokenFor(ctx, 'ST001'), 'GET', '/api/v1/learner/net/ice');
    assert.equal(r.s, 200);
    assert.ok(Array.isArray(r.j.iceServers) && r.j.iceServers[0].urls);
    assert.equal(typeof r.j.relayConfigured, 'boolean');
    assert.equal(JSON.stringify(r.j).includes('credential'), false);
  }));

test('limiter allows sixty a minute per person and frees them after the minute', () => {
  let t = 0;
  const allow = makeLimiter(3, () => t);
  assert.deepEqual([allow('a'), allow('a'), allow('a'), allow('a')], [true, true, true, false]);
  assert.equal(allow('b'), true, 'a different person has their own allowance');
  t = 61000;
  assert.equal(allow('a'), true);
});

test('cleanReport clamps numbers, drops unknown verdicts and keeps only known fields', () => {
  const c = cleanReport({
    rttMs: '120',
    jitterMs: -5,
    downKbps: 1e12,
    verdict: 'excellent',
    effectiveType: '5g',
    hack: 1,
    candidates: { relay: 1 },
  });
  assert.deepEqual(c, {
    rttMs: 120,
    jitterMs: 0,
    downKbps: 10000000,
    upKbps: null,
    verdict: null,
    effectiveType: null,
    candidates: { host: false, srflx: false, relay: true },
  });
});

test('summarizeRtt drops the slow first sample, and reports jitter as the average step', () => {
  const s = N.summarizeRtt([400, 100, 110, 90, 100, 120]);
  assert.equal(s.n, 5);
  assert.equal(s.min, 90);
  assert.equal(s.median, 100);
  assert.equal(s.jitter, 15);
  assert.equal(N.summarizeRtt([50, 70]).n, 2, 'few samples are all kept');
  assert.deepEqual(N.summarizeRtt([]), { n: 0, min: null, median: null, jitter: null, max: null });
  assert.equal(N.summarizeRtt([NaN, 80, undefined]).median, 80);
});

test('kbps and bestKbps measure transfers and ignore bad ones', () => {
  assert.equal(N.kbps(125000, 1000), 1000);
  assert.equal(N.kbps(0, 100), null);
  assert.equal(N.kbps(100, 0), null);
  assert.equal(
    N.bestKbps([
      { bytes: 65536, ms: 400 },
      { bytes: 262144, ms: 500 },
      { bytes: 0, ms: 10 },
    ]),
    4194,
  );
  assert.equal(N.bestKbps([]), null);
});

test('classify: a good line gets full video; a slow one is told what to do', () => {
  const good = N.classify({ rttMs: 60, jitterMs: 8, downKbps: 8000, upKbps: 2000 });
  assert.equal(good.grade, 'good');
  assert.equal(good.mode, 'full');
  assert.equal(good.canSendVideo, true);
  assert.equal(good.maxVideoTiles, 8);
  const lowUp = N.classify({ rttMs: 80, jitterMs: 10, downKbps: 6000, upKbps: 200 });
  assert.equal(lowUp.canSendVideo, false);
  assert.equal(lowUp.mode, 'saver');
  assert.ok(lowUp.issues.some(i => i.code === 'up-low'));
  const bad = N.classify({ rttMs: 800, jitterMs: 200, downKbps: 90, upKbps: 40 });
  assert.equal(bad.grade, 'bad');
  assert.equal(bad.mode, 'audio');
  assert.equal(bad.canReceiveVideo, false);
  assert.ok(bad.advice[0].includes('sound only'));
  const none = N.classify({});
  assert.equal(none.grade, 'bad');
  assert.equal(none.issues[0].code, 'no-data');
});

test('classify: uneven connections and relay-only networks are called out', () => {
  const r = N.classify({ rttMs: 100, jitterMs: 90, downKbps: 5000, upKbps: 1500, relayOnly: true });
  assert.ok(r.issues.some(i => i.code === 'jitter'));
  assert.ok(r.issues.some(i => i.code === 'relay-only'));
  assert.ok(r.advice.some(a => a.includes('closer to your router')));
  assert.ok(r.advice.some(a => a.includes('phone')));
});

test('candidateKinds reads ICE candidate lines, and the helpers interpret them', () => {
  const k = N.candidateKinds([
    'candidate:1 1 udp 2122 192.168.1.5 5000 typ host',
    { candidate: 'candidate:2 1 udp 1686 41.90.1.2 6000 typ srflx raddr 0.0.0.0' },
    'garbage',
  ]);
  assert.deepEqual(k, { host: true, srflx: true, relay: false });
  assert.equal(N.relayOnly({ host: false, srflx: false, relay: true }), true);
  assert.equal(N.relayOnly(k), false);
  assert.equal(N.stunBlocked({ host: true, srflx: false, relay: false }), true);
  assert.equal(N.candidateKinds(['x typ prflx']).srflx, true);
});

test('meshPeers is how many streams the upload can carry at once', () => {
  assert.equal(N.meshPeers(2000), 3);
  assert.equal(N.meshPeers(400), 0);
  assert.equal(N.meshPeers(null), 0);
  assert.equal(N.meshPeers(1000, 50), 16);
});

test('trend compares recent tests with older ones and shareText summarises the result', () => {
  const mk = down => ({ rttMs: 100, downKbps: down });
  assert.equal(N.trend([mk(1000)]).word, 'Not enough tests yet');
  assert.equal(N.trend([mk(5000), mk(5200), mk(2000), mk(2100)]).direction, 1);
  assert.equal(N.trend([mk(1000), mk(1100), mk(4000), mk(4000)]).direction, -1);
  assert.equal(N.trend([mk(3000), mk(3100), mk(3000), mk(3050)]).direction, 0);
  const t = N.shareText({ grade: 'fair', rttMs: 212.4, downKbps: 900, upKbps: 300, mode: 'saver' }, 'Amina');
  assert.equal(
    t,
    'Amina: my connection test says fair. Response 212 ms. Download 900 kbit/s. Upload 300 kbit/s. I will use data saver.',
  );
});
