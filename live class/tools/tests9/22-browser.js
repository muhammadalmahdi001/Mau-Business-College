// Real Chromium (Playwright) drives the five B9 browser modules against the real server.
import { hasBrowser, launch, pageAs } from '../lib/pw.js';
import { mkLive } from '../lib/mk8.js';
import { isolate } from '../lib/iso9.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr } = W;
  const T = n => ctx.db.t(n);
  const uid = e => ctx.identity.ensure(e).id;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 9000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try {
        if (await f()) return true;
      } catch {}
      await sleep(150);
    }
    return false;
  };
  if (!hasBrowser()) {
    ok(false, 'B9-129..135 Chromium is not available in this environment');
    return;
  }
  const br = await launch();
  const live = mkLive(ctx, { title: 'B9 browser live', students: ['ST001', 'ST002'] });
  const S = live.s.id;
  try {
    // ---- B9-132 support matrix: the app loads the global module after sign-in
    const P = await pageAs(t, br, 'ST001', '/');
    const page = P.page;
    ok(
      await until(() => T('b9_support').find(x => x.userId === uid('ST001'))),
      'B9-132 the app reported this browser by itself after sign-in',
    );
    const sup = T('b9_support').find(x => x.userId === uid('ST001'));
    ok(
      sup.family === 'Chrome' &&
        sup.version > 80 &&
        [
          'webrtc',
          'mediaRecorder',
          'eventSource',
          'webCrypto',
          'indexedDb',
          'fetchStreams',
          'esModules',
        ].every(k => sup.features[k] === true),
      'B9-132 real Chromium reports every required feature: ' + sup.family + ' ' + sup.version,
    );
    const det = await page.evaluate(async () => {
      const m = await import('/js/live/b9-132-support.js');
      return m.detect();
    });
    ok(
      det.webrtc === true && det.screenCapture === true && typeof det.serviceWorker === 'boolean',
      'B9-132 detect() returns booleans for every feature',
    );
    ok(
      (await call(tr.token, 'GET', '/api/v1/b9/cap/browser-matrix')).j.rows.some(
        x => /^Chrome \d+$/.test(x.browser) && x.fullPct === 100,
      ),
      'B9-132 matrix shows the real browser as fully supported',
    );
    // ---- B9-134 accessibility scan: exact counts on a constructed tree
    const sc = await page.evaluate(async () => {
      const m = await import('/js/live/b9-134-a11y.js');
      const d = document.createElement('div');
      d.innerHTML =
        '<h1>a</h1><h3>skip</h3><img src="x.png"><img src="y.png" alt=""><img src="z.png" alt="ok"><button></button><button>Named</button><a href="#"></a><input type="text"><label>L<input type="text"></label><input type="hidden"><div tabindex="3"></div><div tabindex="0"></div>';
      document.body.append(d);
      const r = m.scan(d);
      d.remove();
      return r;
    });
    ok(
      sc.imgNoAlt === 1 &&
        sc.buttonNoName === 2 &&
        sc.inputNoLabel === 1 &&
        sc.positiveTabindex === 1 &&
        sc.headingSkips === 1 &&
        sc.noMainLandmark === 1 &&
        sc.noLangAttr === 0,
      'B9-134 scan counts equal hand count: ' + JSON.stringify(sc),
    );
    ok(
      await until(() => page.evaluate(() => !!(window.__lcB9 && window.__lcB9.a11y && window.__lcB9.perf))),
      'B9-134 the app loaded the accessibility and performance modules by itself',
    );
    await page.evaluate(() => window.__lcB9.a11y.send());
    ok(
      await until(() => T('b9_a11y').find(x => x.userId === uid('ST001'))),
      'B9-134 real screen scanned and reported',
    );
    const a = T('b9_a11y').find(x => x.userId === uid('ST001'));
    ok(
      a.screen.length > 0 && a.total >= 0 && Object.keys(a.counts).length === 8,
      'B9-134 report has all 8 checks for screen “' + a.screen + '”: ' + a.total + ' finding(s)',
    );
    // ---- B9-133 device performance
    await sleep(1500);
    const sent = await until(async () => {
      await page.evaluate(() => window.__lcB9.perf.send());
      return T('b9_perf').find(x => x.userId === uid('ST001'));
    }, 8000);
    const pf = T('b9_perf').find(x => x.userId === uid('ST001'));
    ok(
      sent &&
        ['low', 'mid', 'high'].includes(pf.class) &&
        pf.droppedFramePct >= 0 &&
        pf.droppedFramePct <= 100 &&
        pf.longTaskMsPerMin >= 0 &&
        pf.cores >= 1,
      'B9-133 real measurements reported: ' + JSON.stringify(pf),
    );
    await P.ctx.close();
    // ---- B9-129 audio-video sync with a real playing video (recorded in the page from a canvas)
    const Q = await pageAs(t, br, 'ST001', '/');
    const q = Q.page;
    await q.evaluate(async () => {
      const cv = document.createElement('canvas');
      cv.width = 160;
      cv.height = 90;
      const g = cv.getContext('2d');
      let n = 0;
      const iv = setInterval(() => {
        g.fillStyle = n++ % 2 ? '#f00' : '#00f';
        g.fillRect(0, 0, 160, 90);
      }, 33);
      const rec = new MediaRecorder(cv.captureStream(30), { mimeType: 'video/webm' });
      const chunks = [];
      rec.ondataavailable = e => chunks.push(e.data);
      const done = new Promise(r => {
        rec.onstop = r;
      });
      rec.start();
      await new Promise(r => setTimeout(r, 2500));
      rec.stop();
      await done;
      clearInterval(iv);
      const v = document.createElement('video');
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.src = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }));
      v.style.cssText = 'position:fixed;right:0;bottom:0;width:160px';
      document.body.append(v);
      await v.play();
      window.__vid = v;
    });
    await q.evaluate(async S => {
      const { api } = await import('/js/api.js');
      const m = await import('/js/live/b9-129-av-sync.js');
      window.__av = await m.default({ api, sid: S, isStaff: false, me: {}, on() {} });
      window.__avm = m;
    }, S);
    await q.evaluate(() => window.__av.attach());
    ok(
      await until(() => q.evaluate(() => window.__av.samples.length >= 5)),
      'B9-129 frame callbacks produced samples from a playing video',
    );
    const med = await q.evaluate(() => window.__avm.median([10, 300, -20, 40, 5]));
    ok(med === 10, 'B9-129 median helper: ' + med);
    const rep = await q.evaluate(async () => {
      const r = await window.__av.report();
      return r;
    });
    ok(
      rep && ['ok', 'audio early', 'audio late'].includes(rep.verdict),
      'B9-129 report accepted by the server: ' + JSON.stringify(rep),
    );
    const av = T('b9_avsync').find(x => x.sessionId === S && x.userId === uid('ST001'));
    ok(
      av && Math.abs(av.offsetMs) < 200 && av.n >= 5,
      'B9-129 a file video plays with audio and picture clocks within 200 ms: ' +
        JSON.stringify(av && [av.offsetMs, av.n]),
    );
    ok(
      (await call(tr.token, 'GET', `/api/v1/b9/cap/av-sync?sessionId=${S}`)).j.rows.length === 1,
      'B9-129 trainer sees the student in the table',
    );
    const staffInst = await q.evaluate(async S => {
      const { api } = await import('/js/api.js');
      const m = await import('/js/live/b9-129-av-sync.js');
      return Object.keys(await m.default({ api, sid: S, isStaff: true, me: {}, on() {} })).length;
    }, S);
    ok(staffInst === 0, 'B9-129 staff browsers are not measured');
    await q.evaluate(() => window.__av.stop());
    // ---- B9-135 annotation overlay on a real element
    const mat = T('materials').insert({
      sessionId: S,
      title: 'Browser.pdf',
      status: 'published',
      versions: [],
    });
    const An = await pageAs(t, br, 'ST001', '/');
    const ap = An.page;
    await ap.evaluate(() => {
      const d = document.createElement('div');
      d.id = 'pg';
      d.style.cssText = 'position:fixed;left:20px;top:20px;width:400px;height:500px;background:#eee';
      document.body.append(d);
    });
    await ap.evaluate(async id => {
      const { api } = await import('/js/api.js');
      const m = await import('/js/live/b9-135-annotate.js');
      await m.default({ api });
      window.__ann = await window.__lcB9.annotate.mount(document.getElementById('pg'), {
        materialId: id,
        page: 1,
        layer: 'private',
      });
    }, mat.id);
    await ap.mouse.move(70, 120);
    await ap.mouse.down();
    await ap.mouse.move(220, 170, { steps: 5 });
    await ap.mouse.up();
    ok(
      await until(() => T('b9_annot').find(x => x.materialId === mat.id && x.userId === uid('ST001'))),
      'B9-135 dragging on the page creates a highlight on the server',
    );
    const an = T('b9_annot').find(x => x.materialId === mat.id);
    ok(
      an.kind === 'highlight' &&
        an.layer === 'private' &&
        Math.abs(an.rect.x - 0.125) < 0.02 &&
        Math.abs(an.rect.y - 0.2) < 0.02 &&
        Math.abs(an.rect.w - 0.375) < 0.03 &&
        Math.abs(an.rect.h - 0.1) < 0.02,
      'B9-135 rectangle stored as page fractions (x .125, y .2, w .375, h .1): ' + JSON.stringify(an.rect),
    );
    ok(
      await until(() => ap.evaluate(() => document.querySelectorAll('#pg svg rect').length === 1)),
      'B9-135 the overlay draws the saved highlight',
    );
    await ap.evaluate(() => window.__ann.unmount());
    ok(
      await ap.evaluate(() => document.querySelectorAll('#pg svg').length === 0),
      'B9-135 unmount removes the overlay',
    );
  } finally {
    await br.close();
  }
}
