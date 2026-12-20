// Tests for B11-090..094 (labs and acceptance scenarios).
import { coverage, SCREENS, TECH } from '../../src/services/b11/519-labs/b11-090-a11y-test-kit.js';
import { targetOf, TARGETS } from '../../src/services/b11/519-labs/b11-091-browser-lab.js';
import { judgeNetwork, PROFILES } from '../../src/services/b11/519-labs/b11-092-network-lab.js';
import { classify } from '../../src/services/b11/519-labs/b11-093-device-perf-lab.js';
import { validateScenario, pick } from '../../src/services/b11/519-labs/b11-094-acceptance-scenarios.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, aud, st1, tr, live } = W;
  ok(
    SCREENS.length * TECH.length === 49 &&
      coverage([]).percentTested === 0 &&
      coverage([
        { screen: SCREENS[0], tech: TECH[0], result: 'pass', at: 1 },
        { screen: SCREENS[0], tech: TECH[0], result: 'fail', at: 2 },
      ]).failed === 1,
    'B11-090 the plan has 49 cells and the latest result per cell counts',
  );
  let r = await call(adm.token, 'POST', '/api/v1/b11/lab/a11y', {
    screen: 'classroom',
    tech: 'NVDA + Firefox',
    result: 'fail',
  });
  ok(r.s === 400 && r.j.error === 'notes_required_for_failure', 'B11-090 a failure needs notes');
  r = await call(adm.token, 'POST', '/api/v1/b11/lab/a11y', {
    screen: 'classroom',
    tech: 'NVDA + Firefox',
    result: 'fail',
    notes: 'Mute button has no name',
  });
  ok(r.s === 200, 'B11-090 a tester records a failure with notes');
  r = await call(adm.token, 'POST', '/api/v1/b11/lab/a11y', {
    screen: 'moon base',
    tech: 'NVDA + Firefox',
    result: 'pass',
  });
  ok(r.s === 400, 'B11-090 a cell outside the plan is refused');
  r = await call(aud.token, 'GET', '/api/v1/b11/lab/a11y');
  ok(
    r.j.result.tested === 1 && r.j.result.failed === 1 && r.j.result.total === 49,
    'B11-090 the auditor sees coverage',
  );
  ok(
    targetOf(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17.0 Mobile Safari/604.1',
    ) === 'safari-ios' &&
      targetOf('Mozilla/5.0 (Linux; Android 13) Chrome/120.0.0.0 Mobile Safari/537.36') ===
        'chrome-android' &&
      targetOf('Mozilla/5.0 (Windows NT 10.0) Chrome/120.0.0.0 Safari/537.36 Edg/120.0') === 'edge-desktop' &&
      targetOf('Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko/20100101 Firefox/120.0') ===
        'firefox-desktop' &&
      TARGETS.length === 6,
    'B11-091 user agents map to the six target browsers',
  );
  r = await call(
    st1.token,
    'POST',
    '/api/v1/b11/lab/browsers',
    {
      results: {
        getUserMedia: true,
        webrtcLoopback: true,
        eventStream: true,
        audioContext: true,
        mediaRecorder: false,
      },
    },
    { headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko/20100101 Firefox/120.0' } },
  );
  ok(r.j.result.target === 'firefox-desktop', 'B11-091 a lab result is filed under the right browser');
  r = await call(
    st1.token,
    'POST',
    '/api/v1/b11/lab/browsers',
    { results: { getUserMedia: true, webrtcLoopback: false, eventStream: true, audioContext: true } },
    { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0.0.0 Safari/537.36' } },
  );
  r = await call(tr.token, 'GET', '/api/v1/b11/lab/browsers');
  const row = n => r.j.result.rows.find(x => x.target === n);
  ok(
    row('firefox-desktop').passed &&
      !row('chrome-desktop').passed &&
      row('chrome-desktop').failing === 'webrtcLoopback' &&
      !row('safari-ios').tested,
    'B11-091 the board shows passed, failing check and not tested',
  );
  const good = judgeNetwork('regular-3g', { dashboardMs: 3000, joinMs: 5000, kbps: 900, audioKept: true }),
    bad = judgeNetwork('slow-3g', { dashboardMs: 40000, joinMs: 20000, kbps: 50, audioKept: false });
  ok(
    good.passed &&
      !bad.passed &&
      bad.rows.filter(x => !x.pass).length === 4 &&
      judgeNetwork('mars', {}) === null &&
      Object.keys(PROFILES).length === 4,
    'B11-092 profile budgets judge real timings',
  );
  r = await call(st1.token, 'POST', '/api/v1/b11/lab/network', {
    profile: 'good-4g',
    dashboardMs: 900,
    joinMs: 1500,
    kbps: 8000,
  });
  ok(r.s === 200 && r.j.result.passed, 'B11-092 a good-4G result passes');
  r = await call(st1.token, 'POST', '/api/v1/b11/lab/network', {
    profile: 'nope',
    dashboardMs: 1,
    joinMs: 1,
    kbps: 1,
  });
  ok(r.s === 400, 'B11-092 an unknown profile is refused');
  r = await call(tr.token, 'GET', '/api/v1/b11/lab/network');
  ok(
    r.j.result.rows.find(x => x.key === 'good-4g').passed &&
      !r.j.result.rows.find(x => x.key === 'edge-2g').tested,
    'B11-092 the board shows which profiles were tested',
  );
  ok(
    classify({ frames: 600, droppedPct: 2, p95Ms: 18, longTaskMsPerMin: 100 }).class === 'high' &&
      classify({ frames: 300, droppedPct: 15, p95Ms: 40, longTaskMsPerMin: 1500 }).class === 'mid' &&
      classify({ frames: 120, droppedPct: 40, p95Ms: 90, longTaskMsPerMin: 6000, cores: 2, memoryGb: 1 })
        .maxTiles === 6,
    'B11-093 devices are classed with tile and quality advice',
  );
  r = await call(st1.token, 'POST', '/api/v1/b11/lab/device', {
    frames: 500,
    droppedPct: 50,
    p95Ms: 120,
    longTaskMsPerMin: 9000,
    cores: 2,
    memoryGb: 1,
  });
  ok(
    r.j.result.class === 'low' && r.j.result.videoTier === 'low',
    'B11-093 a struggling device is classed low',
  );
  r = await call(tr.token, 'GET', '/api/v1/b11/lab/device');
  ok(
    r.j.result.rows.find(x => x.class === 'low').count === 1,
    'B11-093 the class table fills from real devices',
  );
  // acceptance scenarios
  ok(
    validateScenario({
      title: 'ok scenario',
      steps: [{ as: 'ST001', method: 'GET', path: '/api/v1/me', expectStatus: 200 }],
    }).length === 0 &&
      validateScenario({ title: 'x', steps: [] }).length >= 2 &&
      validateScenario({
        title: 'long enough',
        steps: [{ as: 'bob', method: 'GET', path: '/etc/passwd', expectStatus: 200 }],
      }).length === 2 &&
      validateScenario({
        title: 'long enough',
        steps: [{ as: 'ADM001', method: 'POST', path: '/api/v1/b11/drill/full-disk', expectStatus: 200 }],
      }).length === 1 &&
      pick({ a: { b: [1, { c: 5 }] } }, 'a.b.1.c') === 5,
    'B11-094 scenario validation and field lookup',
  );
  const sid = live.session.id;
  r = await call(adm.token, 'POST', '/api/v1/b11/acceptance/scenarios', {
    title: 'A student sees the class and the lead may pause it',
    steps: [
      {
        as: 'ST001',
        method: 'GET',
        path: `/api/v1/sessions/${sid}`,
        expectStatus: 200,
        expectField: { path: 'session.status', equals: 'live' },
      },
      { as: 'ST001', method: 'POST', path: `/api/v1/sessions/${sid}/pause`, expectStatus: 403 },
      { as: 'TR001', method: 'POST', path: `/api/v1/sessions/${sid}/pause`, expectStatus: 200 },
      { as: 'TR001', method: 'POST', path: `/api/v1/sessions/${sid}/resume`, expectStatus: 200 },
    ],
  });
  ok(r.s === 201, 'B11-094 a scenario is proposed');
  const id = r.j.result.id;
  r = await call(adm.token, 'POST', `/api/v1/b11/acceptance/scenarios/${id}/approve`, {});
  ok(r.s === 403, 'B11-094 the proposer cannot approve');
  ctx.db.t('b11_acceptance').update(id, { proposedBy: 'x' });
  r = await call(adm.token, 'POST', `/api/v1/b11/acceptance/scenarios/${id}/approve`, {});
  ok(r.s === 200, 'B11-094 a second administrator approves');
  r = await call(adm.token, 'POST', '/api/v1/b11/acceptance/run', {});
  ok(
    r.s === 200 && r.j.result.passed && r.j.result.rows.length === 4,
    'B11-094 the approved scenario runs against the live system and passes',
  );
  r = await call(adm.token, 'POST', '/api/v1/b11/acceptance/scenarios', {
    title: 'A scenario that must fail',
    steps: [{ as: 'ST001', method: 'GET', path: `/api/v1/sessions/${sid}`, expectStatus: 404 }],
  });
  ctx.db.t('b11_acceptance').update(r.j.result.id, { proposedBy: 'x', state: 'approved' });
  r = await call(adm.token, 'POST', '/api/v1/b11/acceptance/run', {});
  ok(
    !r.j.result.passed && r.j.result.rows.some(x => !x.pass),
    'B11-094 a wrong expectation is reported as a failure',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/acceptance/scenarios');
  ok(
    r.j.result.rows.some(x => x.lastResult === 'FAILED') &&
      r.j.result.rows.some(x => x.lastResult === 'passed'),
    'B11-094 the last result is kept per scenario',
  );
  r = await call(st1.token, 'GET', '/api/v1/b11/acceptance/scenarios');
  ok(r.s === 403, 'B11-094 students cannot see the scenarios');
}
