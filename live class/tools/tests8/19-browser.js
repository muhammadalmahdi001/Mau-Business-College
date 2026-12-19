// Known-answer tests for B8-113..B8-122: real Chromium (Playwright) drives the real client modules against the real server.
import { hasBrowser, launch, pageAs } from '../lib/pw.js';
import { mkLive } from '../lib/mk8.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1, st2 } = W;
  const T = n => ctx.db.t(n);
  const uid = e => ctx.identity.ensure(e).id;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 8000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try {
        const v = await f();
        if (v) return v;
      } catch {}
      await sleep(100);
    }
    return false;
  };
  if (!hasBrowser()) {
    ok(false, 'B8-113..122 Chromium is not available in this environment');
    return;
  }
  const br = await launch();
  const live = mkLive(ctx, { title: 'Browser live', students: ['ST001', 'ST002'] });
  const S = live.s.id;
  const errs = [];
  try {
    // ---- global modules loaded by the app itself after sign-in: B8-115, 117, 120, 121
    const P = await pageAs(t, br, 'ST001', '/');
    const page = P.page;
    await page.waitForSelector('#b8-rtt', { timeout: 10000 }).catch(() => {});
    ok(
      await until(async () => /ms/.test(await page.textContent('#b8-rtt'))),
      'B8-115 badge appears in the real app and shows a time',
    );
    const gr = await page.getAttribute('#b8-rtt', 'data-grade');
    ok(['Good', 'Fair', 'Poor'].includes(gr), 'B8-115 badge grade is Good/Fair/Poor on localhost: ' + gr);
    const gu = await page.evaluate(async () => {
      const m = await import('/js/live/b8-115-rtt-badge.js');
      return [
        m.grade(50),
        m.grade(150),
        m.grade(400),
        m.grade(null),
        m.grade(99),
        m.grade(100),
        m.grade(299),
        m.grade(300),
      ];
    });
    ok(gu.join() === 'Good,Fair,Poor,Offline,Good,Fair,Fair,Poor', 'B8-115 grade boundaries 100/300 ms');
    const rp = await call(st1.token, 'POST', '/api/v1/b8/browser/rtt', { medianMs: 450, samples: 12 });
    ok(
      rp.s === 201 &&
        rp.j.grade === 'Poor' &&
        (await call(tr.token, 'GET', '/api/v1/b8/browser/rtt-summary')).j.rows.some(x => x.grade === 'Poor'),
      'B8-115 report stored and visible to staff',
    );
    ok(
      (await call(st1.token, 'POST', '/api/v1/b8/browser/rtt', { medianMs: -1, samples: 1 })).s === 400 &&
        (await call(st1.token, 'GET', '/api/v1/b8/browser/rtt-summary')).s === 403,
      'B8-115 validation and staff-only summary',
    );
    ok(
      await until(() =>
        page.evaluate(
          () => document.documentElement.dataset.theme && document.documentElement.dataset.motion,
        ),
      ),
      'B8-117 (superseded) the app sets its own data-theme from saved preferences',
    );
    // B8-117 device-follow/override checks removed: the rebuilt frontend owns theming (core/state.js applyPrefs); the legacy module is not loaded.

    ok(
      (await call(st1.token, 'PUT', '/api/v1/b8/browser/theme', { theme: 'purple' })).s === 400 &&
        (await call(st1.token, 'PUT', '/api/v1/b8/browser/theme', { theme: 'dark' })).s === 200 &&
        (await call(st1.token, 'GET', '/api/v1/b8/browser/theme')).j.result.theme === 'dark',
      'B8-117 saved override validated and stored',
    );
    await call(st1.token, 'PUT', '/api/v1/b8/browser/theme', { theme: 'auto' });
    ok(
      await until(() => T('b8_bandwidth').find(x => x.userId === uid('ST001'))),
      'B8-121 app measured and reported bandwidth after sign-in',
    );
    const bw = T('b8_bandwidth').find(x => x.userId === uid('ST001'));
    ok(bw && bw.mbps > 0, 'B8-121 stored a positive Mbit/s: ' + bw?.mbps);
    await page
      .waitForFunction(() => window.__lcB8?.bandwidth?.measure, null, { timeout: 15000 })
      .catch(() => {});
    const mm = await page.evaluate(() => window.__lcB8.bandwidth.measure(64));
    ok(mm.kb === 64 && mm.ms >= 1 && mm.mbps > 0, 'B8-121 measure(64 KB) returns speed');
    const pr = await call(st1.token, 'GET', '/api/v1/b8/browser/probe?kb=10', undefined, { binary: true });
    ok(pr.s === 200 && pr.buf.length === 10240, 'B8-121 probe sends exactly 10 KB');
    ok(
      (await call(st1.token, 'GET', '/api/v1/b8/browser/probe?kb=99999', undefined, { binary: true })).buf
        .length === 1048576,
      'B8-121 probe capped at 1 MB',
    );
    ok(
      (await call(st1.token, 'POST', '/api/v1/b8/browser/bandwidth', { kb: 256, ms: 2048 })).j.mbps === 1 &&
        (await call(st1.token, 'POST', '/api/v1/b8/browser/bandwidth', { kb: 256, ms: 2048 })).j.band ===
          'low-bandwidth',
      'B8-121 256 KB in 2.048 s = 1.0 Mbit/s → low-bandwidth',
    );
    ok(
      (await call(tr.token, 'GET', '/api/v1/b8/browser/bandwidth-summary')).j.low >= 1 &&
        (await call(st2.token, 'GET', '/api/v1/b8/browser/bandwidth-summary')).s === 403,
      'B8-121 staff see the low-bandwidth count, students cannot',
    );
    ok(
      await until(() => T('b8_webrtc').find(x => x.userId === uid('ST001')), 12000),
      'B8-120 app ran the self-test and reported',
    );
    const wr = T('b8_webrtc').find(x => x.userId === uid('ST001'));
    ok(
      wr && wr.ok === true && wr.ms < 5000 && wr.family === 'Chrome',
      'B8-120 loopback peer connection passed in Chromium (family Chrome, ' + wr?.ms + ' ms)',
    );
    ok(
      !JSON.stringify(wr).includes('candidate') && !JSON.stringify(wr).includes('Mozilla'),
      'B8-120 no candidates or raw UA stored',
    );
    const ws = (await call(adm.token, 'GET', '/api/v1/b8/browser/webrtc-summary')).j;
    ok(
      ws.rows.some(x => x.family === 'Chrome' && x.passPct === 100),
      'B8-120 admin summary shows pass rate',
    );
    ok(
      (await call(st1.token, 'POST', '/api/v1/b8/browser/webrtc-test', { ok: 'x', ms: 1 })).s === 400,
      'B8-120 validation',
    );
    ok(
      P.errors.filter(e => !/favicon|Failed to load resource/.test(e)).length === 0,
      'B8-113..122 no page errors from the app with all modules loaded: ' +
        JSON.stringify(P.errors.slice(0, 3)),
    );
    // ---- session modules, driven with a real api object and a real session
    const inject = async (pg, name, extra = '') =>
      pg.evaluate(
        async ({ name, S, extra }) => {
          const { api } = await import('/js/api.js');
          const m = await import('/js/live/' + name);
          const handlers = {};
          const c = {
            api,
            sid: S,
            me: { id: 'me' },
            isStaff: false,
            on: (t, f) => (handlers[t] ||= []).push(f),
            emit: (t, d) => (handlers[t] || []).forEach(f => f(d)),
          };
          window.__c = c;
          window.__inst = await m.default(c);
          return !!window.__inst;
        },
        { name, S, extra },
      );
    // B8-113
    await page.evaluate(() => {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div id="fx"><button id="bm">Mute</button><button id="bh">✋ Raise hand</button><button id="bl" disabled>Lower hand</button><input id="ci" placeholder="Message"></div>',
      );
      window.__clk = [];
      for (const id of ['bm', 'bh']) document.getElementById(id).onclick = () => window.__clk.push(id);
    });
    await inject(page, 'b8-113-shortcuts.js');
    await page.keyboard.press('Alt+m');
    await page.keyboard.press('Alt+h');
    ok(
      (await page.evaluate(() => window.__clk.join())) === 'bm,bh',
      'B8-113 Alt+M and Alt+H click the real buttons',
    );
    await page.focus('#ci');
    await page.keyboard.type('mh');
    ok(
      (await page.evaluate(() => window.__clk.length)) === 2 && (await page.inputValue('#ci')) === 'mh',
      'B8-113 plain typing in the chat box is not captured',
    );
    await page.keyboard.press('Alt+l');
    ok(
      /not available/.test(await page.textContent('#live')),
      'B8-113 disabled button is not clicked; user is told',
    );
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press('Alt+c');
    ok((await page.evaluate(() => document.activeElement.id)) === 'ci', 'B8-113 Alt+C focuses the chat box');
    await page.keyboard.press('Alt+/');
    ok((await page.locator('#b8-shortcuts li').count()) === 6, 'B8-113 help dialog lists 6 shortcuts');
    await page.keyboard.press('Escape');
    ok((await page.locator('#b8-shortcuts').count()) === 0, 'B8-113 Escape closes it');
    await page.evaluate(() => window.__inst.stop());
    await page.keyboard.press('Alt+m');
    ok((await page.evaluate(() => window.__clk.length)) === 2, 'B8-113 stop() unbinds');
    ok(
      (await call(st1.token, 'GET', '/api/v1/b8/browser/shortcuts')).j.rows.length === 6,
      'B8-113 server list',
    );
    // B8-116
    await page.evaluate(() => {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div class="room"><div id="stage">stage</div><div id="side">side</div></div>',
      );
    });
    await call(st1.token, 'PUT', '/api/v1/b8/browser/focus', { on: false });
    await inject(page, 'b8-116-focus.js');
    ok((await page.isVisible('#side')) === true, 'B8-116 side column visible by default');
    await page.keyboard.press('Alt+f');
    ok(
      await until(async () => !(await page.isVisible('#side')) && (await page.isVisible('#stage'))),
      'B8-116 Alt+F hides the side column, stage stays',
    );
    ok(
      await until(
        async () => (await call(st1.token, 'GET', '/api/v1/b8/browser/focus')).j.result.on === true,
      ),
      'B8-116 choice saved on the server',
    );
    ok(/Stage-only layout on/.test(await page.textContent('#live')), 'B8-116 screen-reader notice');
    await page.evaluate(() => {
      window.__inst.stop();
    });
    ok(await page.isVisible('#side'), 'B8-116 stop() restores layout');
    await inject(page, 'b8-116-focus.js');
    ok(
      await until(async () => !(await page.isVisible('#side'))),
      'B8-116 saved preference applied on next start',
    );
    await page.evaluate(() => window.__inst.stop());
    await call(st1.token, 'PUT', '/api/v1/b8/browser/focus', { on: false });
    ok(
      (await call(st1.token, 'PUT', '/api/v1/b8/browser/focus', { on: 'yes' })).s === 400,
      'B8-116 validation',
    );
    // B8-119
    await call(adm.token, 'PUT', '/api/v1/b8/browser/timer-thresholds', { seconds: '5,10' });
    ok(
      (await call(st1.token, 'GET', '/api/v1/b8/browser/timer-thresholds')).j.seconds.join() === '10,5' &&
        (await call(adm.token, 'PUT', '/api/v1/b8/browser/timer-thresholds', { seconds: 'a,2' })).s === 400 &&
        (await call(st1.token, 'PUT', '/api/v1/b8/browser/timer-thresholds', { seconds: '10' })).s === 403,
      'B8-119 thresholds sorted, validated, admin-only',
    );
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', '<b id="tm" role="timer">Time left: 20s</b>');
    });
    await inject(page, 'b8-119-timer-announcer.js');
    await page.evaluate(() => {
      document.getElementById('tm').textContent = 'Time left: 12s';
    });
    await sleep(150);
    ok((await page.textContent('#live')) !== '10 seconds left', 'B8-119 silent above the first threshold');
    await page.evaluate(() => {
      document.getElementById('tm').textContent = 'Time left: 9s';
    });
    ok(
      await until(async () => (await page.textContent('#live')) === '10 seconds left'),
      'B8-119 announces at 10 s',
    );
    await page.evaluate(() => {
      document.getElementById('live').textContent = 'x';
      document.getElementById('tm').textContent = 'Time left: 8s';
    });
    await sleep(200);
    ok((await page.textContent('#live')) === 'x', 'B8-119 each threshold only once');
    await page.evaluate(() => {
      document.getElementById('tm').textContent = 'Time left: 4s';
    });
    ok(
      await until(async () => (await page.textContent('#live')) === '5 seconds left'),
      'B8-119 announces at 5 s',
    );
    const wd = await page.evaluate(async () => {
      const m = await import('/js/live/b8-119-timer-announcer.js');
      return [m.words(300), m.words(120), m.words(60), m.words(30), m.words(10)];
    });
    ok(
      wd.join('|') === '5 minutes left|2 minutes left|1 minute left|30 seconds left|10 seconds left',
      'B8-119 wording',
    );
    await page.evaluate(() => window.__inst.stop());
    await call(adm.token, 'PUT', '/api/v1/b8/browser/timer-thresholds', { seconds: '300,120,60,30,10' });
    // B8-122
    await call(st1.token, 'PUT', '/api/v1/b8/browser/announcer', { on: true, intervalSec: 3 });
    ok(
      (await call(st1.token, 'PUT', '/api/v1/b8/browser/announcer', { on: true, intervalSec: 1 })).s === 400,
      'B8-122 interval validated (3..60)',
    );
    await call(st1.token, 'PUT', '/api/v1/b8/browser/announcer', { on: true, intervalSec: 3 });
    await inject(page, 'b8-122-announcer.js');
    await page.evaluate(() => {
      document.getElementById('live').textContent = '';
      for (let i = 0; i < 3; i++) window.__c.emit('chat.message', { userId: 'other', text: 'hi' });
      window.__c.emit('chat.message', { userId: 'me', text: 'mine' });
    });
    ok(
      await until(async () => (await page.textContent('#live')) === '3 new chat messages', 6000),
      'B8-122 three messages from others batched into one sentence, own message ignored',
    );
    await page.evaluate(() => {
      document.getElementById('live').textContent = 'quiet';
    });
    await sleep(3500);
    ok((await page.textContent('#live')) === 'quiet', 'B8-122 nothing announced when nothing is new');
    await page.evaluate(() => {
      window.__c.emit('chat.message', { userId: 'other' });
    });
    ok(
      await until(async () => (await page.textContent('#live')) === '1 new chat message', 6000),
      'B8-122 singular wording',
    );
    await page.evaluate(() => window.__inst.stop());
    await call(st1.token, 'PUT', '/api/v1/b8/browser/announcer', { on: false, intervalSec: 3 });
    ok(
      (await inject(page, 'b8-122-announcer.js')) === true &&
        (await page.evaluate(() => Object.keys(window.__inst).length)) === 0,
      'B8-122 switched off → no listener',
    );
    await call(st1.token, 'PUT', '/api/v1/b8/browser/announcer', { on: true, intervalSec: 10 });
    // B8-118 (student) and staff exclusion
    ctx.kit.cfg('away-detector', { awayAfterSec: 30 }).set({ awayAfterSec: 1 });
    const vis = v =>
      page.evaluate(v => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
        document.dispatchEvent(new Event('visibilitychange'));
      }, v);
    await inject(page, 'b8-118-away.js');
    await vis('hidden');
    await sleep(300);
    ok(
      !T('b8_away').find(x => x.sessionId === S && x.userId === uid('ST001'))?.away,
      'B8-118 not away before the threshold',
    );
    ok(
      await until(
        () => T('b8_away').find(x => x.sessionId === S && x.userId === uid('ST001'))?.away === true,
      ),
      'B8-118 hidden > 1 s → reported away',
    );
    const aw = (await call(tr.token, 'GET', `/api/v1/sessions/${S}/b8/away`)).j;
    ok(aw.rows[0].away === 'yes' && aw.rows[0].times === 1, 'B8-118 trainer sees the student as away');
    await sleep(1200);
    await vis('visible');
    ok(
      await until(() => {
        const x = T('b8_away').find(y => y.sessionId === S && y.userId === uid('ST001'));
        return x && x.away === false && x.totalSec >= 2;
      }),
      'B8-118 returning records the seconds away (≥2)',
    );
    ok(
      (await call(tr.token, 'GET', `/api/v1/sessions/${S}/b8/away`)).j.rows[0].away === 'no',
      'B8-118 no longer away',
    );
    await page.evaluate(() => window.__inst.stop());
    await vis('visible');
    ok(
      (await call(st2.token, 'GET', `/api/v1/sessions/${S}/b8/away`)).s === 403 &&
        (await call(tr.token, 'POST', `/api/v1/sessions/${S}/b8/away`, { away: true })).j.ignored === 'staff',
      'B8-118 students cannot read the list; staff reports are ignored',
    );
    const staffInst = await page.evaluate(async S => {
      const { api } = await import('/js/api.js');
      const m = await import('/js/live/b8-118-away.js');
      return Object.keys(await m.default({ api, sid: S, isStaff: true, me: {}, on() {} })).length;
    }, S);
    ok(staffInst === 0, 'B8-118 staff browsers are not tracked');
    // B8-114 offline queue on a real session with request interception
    const P2 = await pageAs(t, br, 'ST002', '/');
    const p2 = P2.page;
    await p2.waitForSelector('#b8-rtt', { timeout: 10000 }).catch(() => {});
    await sleep(1500);
    const seen = [];
    await p2.route('**/quizzes/*/progress', r => {
      seen.push('PUT progress ' + r.request().postData());
      r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    });
    await p2.route('**/quizzes/*/submit', r => {
      seen.push('POST submit');
      r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    });
    await inject(p2, 'b8-114-offline-queue.js');
    const qp = `/api/v1/sessions/${S}/quizzes/q1/progress`,
      qs = `/api/v1/sessions/${S}/quizzes/q1/submit`;
    const online = await p2.evaluate(async qp => {
      const { api } = await import('/js/api.js');
      return api.put(qp, { answers: { a: 1 } });
    }, qp);
    ok(online.ok === true && seen.length === 1, 'B8-114 online requests pass straight through');
    seen.length = 0;
    await P2.ctx.setOffline(true);
    const off = await p2.evaluate(
      async ([qp, qs]) => {
        const { api } = await import('/js/api.js');
        const a = await api.put(qp, { answers: { a: 1 } }),
          b = await api.put(qp, { answers: { a: 2 } }),
          c = await api.post(qs, {});
        return [
          a,
          b,
          c,
          window.__lcB8.offlineQueue.size(),
          JSON.parse(localStorage.getItem('lc_b8_queue:' + window.__c.sid)).map(
            x => x.m + ' ' + JSON.stringify(x.b),
          ),
        ];
      },
      [qp, qs],
    );
    ok(
      off[0].queued &&
        off[1].queued &&
        off[2].queued &&
        off[3] === 2 &&
        off[4][0] === 'PUT {"answers":{"a":2}}' &&
        off[4][1].startsWith('POST'),
      'B8-114 offline: later progress replaces earlier, submit kept after it (2 queued)',
    );
    const nq = await p2.evaluate(async () => {
      const { api } = await import('/js/api.js');
      try {
        await api.get('/api/v1/b8/browser/shortcuts');
        return 'passed';
      } catch (e) {
        return e.constructor.name;
      }
    });
    ok(nq !== 'passed', 'B8-114 other requests are not queued: they fail normally (' + nq + ')');
    await P2.ctx.setOffline(false);
    const fl = await p2.evaluate(() => window.__lcB8.offlineQueue.flush());
    ok(
      fl.done === 2 && fl.dropped === 0 && seen.join('|') === 'PUT progress {"answers":{"a":2}}|POST submit',
      'B8-114 back online: replayed in order, newest progress only: ' + seen.join('|'),
    );
    ok(
      await until(() => T('b8_offline_flushes').find(x => x.sessionId === S && x.replayed === 2)),
      'B8-114 flush reported to the server',
    );
    const ou = (await call(tr.token, 'GET', `/api/v1/sessions/${S}/b8/offline-usage`)).j.result;
    ok(ou.flushes === 1 && ou.replayed === 2 && ou.students === 1, 'B8-114 trainer sees offline usage');
    ok(
      (await p2.evaluate(() => window.__lcB8.offlineQueue.size())) === 0,
      'B8-114 queue is empty after replay',
    );
    await p2.unroute('**/quizzes/*/progress');
    await P2.ctx.setOffline(true);
    await p2.evaluate(async qp => {
      const { api } = await import('/js/api.js');
      await api.put(qp, { answers: { z: 1 } });
    }, qp);
    await P2.ctx.setOffline(false);
    const fl2 = await p2.evaluate(() => window.__lcB8.offlineQueue.flush());
    ok(
      fl2.dropped === 1 && fl2.done === 0,
      'B8-114 a refused replay (server 4xx) is dropped, not retried forever',
    );
    await p2.evaluate(() => window.__inst.stop());
    ok(
      (await call(st2.token, 'GET', `/api/v1/sessions/${S}/b8/offline-usage`)).s === 403 &&
        (
          await call(st2.token, 'POST', `/api/v1/sessions/${S}/b8/offline-flush`, {
            replayed: -1,
            dropped: 0,
            oldestAgeSec: 0,
          })
        ).s === 400,
      'B8-114 usage is staff-only; flush validated',
    );
    ok(
      P2.errors.filter(e => !/favicon|Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(e)).length ===
        0,
      'B8-114 no page errors while offline/online: ' + JSON.stringify(P2.errors.slice(0, 3)),
    );
  } finally {
    await br.close();
  }
}
