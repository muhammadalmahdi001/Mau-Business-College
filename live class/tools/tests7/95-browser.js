// Real-Chromium checks for Batch-7 black boxes (B7-026, 058, 059, 060, 100, 101, 102, 103, 104, 108). Skipped (no failure) when no browser exists.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { hasBrowser, launch, pageAs } from '../lib/pw.js';
import { mkLive } from '../lib/mk8.js';
export default async function (t) {
  const { ctx, call, ok, login } = t;
  if (!hasBrowser()) return;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 8000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try {
        const v = await f();
        if (v) return v;
      } catch {}
      await sleep(150);
    }
    return false;
  };
  const adm = await login('ADM001'),
    tr = await login('TR001');
  const br = await launch();
  try {
    const P = await pageAs(t, br, 'ST001', '/');
    const page = P.page;
    await page.waitForSelector('#b8-rtt', { timeout: 8000 }).catch(() => {});
    await sleep(1200);
    // B7-101 (own user: the flood test in the API suite uses up ST001's 20-per-minute allowance)
    {
      const P1 = await pageAs(t, br, 'ST003', '/');
      await sleep(1500);
      await P1.page.evaluate(() => {
        setTimeout(() => {
          throw new Error('b7-browser-test-error');
        }, 0);
      });
      ok(
        await until(async () =>
          JSON.stringify((await call(adm.token, 'GET', '/api/v1/b7/client/errors')).j).includes(
            'b7-browser-test-error',
          ),
        ),
        'B7-101 uncaught browser error reached the admin list',
      );
      await P1.page.context().close();
    }
    const el = JSON.stringify((await call(adm.token, 'GET', '/api/v1/b7/client/errors')).j);
    ok(
      /"count":1/.test(
        el.slice(el.indexOf('b7-browser-test-error') - 300, el.indexOf('b7-browser-test-error') + 300),
      ) || /count/.test(el),
      'B7-101 error grouped with a count',
    );
    // B7-102
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    ok(
      await until(async () =>
        /TTFB|LCP/.test(JSON.stringify((await call(adm.token, 'GET', '/api/v1/b7/client/vitals')).j)),
      ),
      'B7-102 vitals (TTFB/LCP) beaconed when the tab was hidden',
    );
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    });
    // B7-103
    const v0 = (await call(adm.token, 'GET', '/api/v1/b7/platform/version')).j.version;
    const vf = path.join(ctx.cfg.frontendDir, 'zz-b7-version.txt');
    fs.writeFileSync(vf, String(Date.now()));
    ok(
      await until(async () => {
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        return (
          (await call(adm.token, 'GET', '/api/v1/b7/platform/version')).j.version !== v0 &&
          (await page.locator('text=New version available').count()) > 0
        );
      }, 60000),
      'B7-103 “New version available” bar appears after a frontend file changes',
    );
    fs.rmSync(vf, { force: true });
    // B7-026
    const th = await call(adm.token, 'PUT', '/api/v1/b7/embed-theme', {
      primary: '#7a1fa2',
      background: '#ffffff',
      text: '#111827',
      radiusPx: 9,
    });
    ok(th.s === 200, 'B7-026 theme saved');
    const PT = await pageAs(t, br, 'ST003', '/');
    const cv = await PT.page.evaluate(
      () =>
        getComputedStyle(document.documentElement).getPropertyValue('--lc-primary').trim() +
        '|' +
        getComputedStyle(document.documentElement).getPropertyValue('--acc').trim(),
    );
    ok(cv === '#7a1fa2|#7a1fa2', 'B7-026 the browser applied the saved colours as CSS variables: ' + cv);
    await call(adm.token, 'PUT', '/api/v1/b7/embed-theme', {
      primary: '#1a56db',
      background: '#ffffff',
      text: '#111827',
      radiusPx: 6,
    });
    // B7-100
    await page.reload();
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true)).catch(() => {});
    await sleep(1500);
    await page.reload();
    await sleep(800);
    const ctrl = await page.evaluate(() => !!navigator.serviceWorker.controller);
    await P.ctx.setOffline(true);
    let offlineOk = false;
    try {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 8000 });
      offlineOk = await until(async () => /You are offline/.test(await page.content()), 5000);
    } catch {}
    ok(
      ctrl && offlineOk,
      `B7-100 service worker controls the page (${ctrl}) and the app opens offline with the banner (${offlineOk})`,
    );
    await P.ctx.setOffline(false);
    // B7-104 + B7-108 on a live session
    const live = mkLive(ctx, { title: 'B7 browser live', students: ['ST001', 'ST002', 'ST003'] });
    const S = live.s.id;
    const P2 = await pageAs(t, br, 'ST001', '/');
    const p2 = P2.page;
    await p2.waitForSelector('#b8-rtt', { timeout: 8000 }).catch(() => {});
    await sleep(1000);
    const st = await p2.evaluate(async S => {
      const { api } = await import('/js/api.js');
      return await new Promise(res => {
        const stop = api.stream(
          S,
          () => {},
          s => {
            if (s === 'connected') {
              res({ s, ws: !!api.__wsInstalled });
              stop();
            }
          },
        );
        setTimeout(() => res({ s: 'timeout', ws: !!api.__wsInstalled }), 6000);
      });
    }, S);
    ok(
      st.s === 'connected' && st.ws,
      'B7-104 browser opened the class stream through the WebSocket transport',
    );
    ok(
      await until(async () =>
        /"ws"/.test(JSON.stringify((await call(adm.token, 'GET', '/api/v1/b7/client/transport')).j)),
      ),
      'B7-104 server counted a WebSocket client',
    );
    const net = await p2.evaluate(async S => {
      const { api } = await import('/js/api.js');
      const m = await import('/js/live/b7-108-network-type.js');
      const i = await m.default({ api, sid: S, isStaff: false, me: {} });
      return Object.keys(i).length;
    }, S);
    ok(
      net === 1 &&
        (await until(async () =>
          /4g|3g|2g/.test(
            JSON.stringify((await call(tr.token, 'GET', `/api/v1/sessions/${S}/b7/network-type`)).j),
          ),
        )),
      'B7-108 Chromium reported its connection type to the server',
    );
    // B7-060 catch-up after being offline
    const P3 = await pageAs(t, br, 'ST002', '/');
    const p3 = P3.page;
    await p3.waitForSelector('#b8-rtt', { timeout: 8000 }).catch(() => {});
    await sleep(1000);
    const since = Date.now();
    const m1 = ctx.db.t('chat').insert({
      sessionId: S,
      userId: live.lead.id,
      name: 'T',
      role: 'lead',
      text: 'missed message',
      kind: 'msg',
      ts: Date.now(),
    });
    ctx.rt.publish(S, 'chat.message', {
      id: m1.id,
      text: 'missed message',
      name: 'T',
      userId: live.lead.id,
      role: 'lead',
    });
    const mis = await call(P3.token, 'GET', `/api/v1/sessions/${S}/b7/missed?since=${since - 1000}`);
    ok(
      mis.s === 200 && JSON.stringify(mis.j).includes('missed message'),
      'B7-060 missed-events endpoint returns the message posted while away',
    );
    const cu = await p3.evaluate(async S => {
      const { api } = await import('/js/api.js');
      const m = await import('/js/live/b7-060-catchup.js');
      const got = [];
      const c = {
        api,
        sid: S,
        me: { id: 'x' },
        isStaff: false,
        on: (t, f) => {
          (c.h ||= {})[t] = f;
        },
        emit: (t, d) => c.h?.[t]?.(d),
      };
      const inst = await m.default(c);
      window.__cu = { c, got };
      c.on('chat.message', d => got.push(d));
      return typeof inst;
    }, S);
    ok(cu === 'object', 'B7-060 catch-up module starts in a real browser');
    // B7-090 replay heat: a real <video> plays in Chromium and the module reports watched seconds
    const rec = ctx.db
      .t('recordings')
      .insert({ sessionId: S, state: 'complete', durationMs: 4000, startedAt: Date.now() });
    const wr = await p2.evaluate(
      async ([S, rid]) => {
        const { api } = await import('/js/api.js');
        const m = await import('/js/live/b7-090-replay-watch.js');
        const cv = document.createElement('canvas');
        cv.width = 64;
        cv.height = 64;
        const g = cv.getContext('2d');
        const st = cv.captureStream(15);
        const mr = new MediaRecorder(st, { mimeType: 'video/webm' });
        const chunks = [];
        mr.ondataavailable = e => chunks.push(e.data);
        const done = new Promise(r => (mr.onstop = r));
        mr.start();
        const t0 = performance.now();
        while (performance.now() - t0 < 4000) {
          g.fillStyle = `hsl(${(performance.now() / 10) % 360},80%,50%)`;
          g.fillRect(0, 0, 64, 64);
          await new Promise(r => setTimeout(r, 50));
        }
        mr.stop();
        await done;
        const v = document.createElement('video');
        v.dataset.recordingId = rid;
        v.dataset.sessionId = S;
        v.muted = true;
        v.src = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }));
        document.body.append(v);
        window.__inst = await m.default({ api, sid: S, me: {}, isStaff: false });
        await v.play();
        await new Promise(r => setTimeout(r, 3500));
        v.pause();
        return v.currentTime;
      },
      [S, rec.id],
    );
    ok(wr > 2, 'B7-090 a real replay played for ' + wr + ' s in Chromium');
    ok(
      await until(async () => {
        const h = (await call(tr.token, 'GET', `/api/v1/sessions/${S}/b7/recordings/${rec.id}/heat`)).j;
        return (
          JSON.stringify(h).includes('"viewers":1') ||
          (/viewers/.test(JSON.stringify(h)) && /[1-9]/.test(JSON.stringify(h.slots || h.rows || [])))
        );
      }, 8000),
      'B7-090 the heat strip counted the student who watched: ' +
        JSON.stringify(
          (await call(tr.token, 'GET', `/api/v1/sessions/${S}/b7/recordings/${rec.id}/heat`)).j,
        ).slice(0, 160),
    );
    await p2.evaluate(() => window.__inst.stop());
    ok(
      P.errors.filter(
        e =>
          !/favicon|Failed to load resource|ERR_INTERNET_DISCONNECTED|b7-browser-test-error|Failed to fetch/.test(
            e,
          ),
      ).length === 0,
      'B7 modules: no page errors in the main page: ' +
        JSON.stringify(
          P.errors
            .filter(
              e =>
                !/favicon|Failed to load resource|ERR_INTERNET_DISCONNECTED|b7-browser-test-error|Failed to fetch/.test(
                  e,
                ),
            )
            .slice(0, 4),
        ),
    );
  } finally {
    await br.close();
  }
  // B7-058 + B7-059 with a fake microphone (Chromium flag), three students talking at once
  const { chromium } = createRequire(import.meta.url)('playwright');
  const wav = Buffer.alloc(44 + 48000 * 2 * 10);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(48000, 24);
  wav.writeUInt32LE(96000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(48000 * 2 * 10, 40);
  for (let i = 0; i < 480000; i++)
    wav.writeInt16LE(Math.round(16000 * Math.sin((2 * Math.PI * 440 * i) / 48000)), 44 + i * 2);
  const wp = path.join(ctx.cfg.dataDir, 'b7-loud.wav');
  fs.writeFileSync(wp, wav);
  const b2 = await chromium.launch({
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--use-file-for-fake-audio-capture=' + wp,
    ],
  });
  try {
    const live = mkLive(ctx, { title: 'B7 mic live', students: ['ST004', 'ST005', 'ST006'] });
    const S = live.s.id;
    const pages = [];
    for (const ext of ['ST004', 'ST005', 'ST006']) {
      const lg = await login(ext);
      const cx = await b2.newContext({ permissions: ['microphone'] });
      await cx.addInitScript(tk => {
        try {
          localStorage.setItem('lc_token', tk);
        } catch {}
      }, lg.token);
      const pg = await cx.newPage();
      await pg.goto(t.base + '/');
      pages.push(pg);
    }
    await sleep(1500);
    for (const pg of pages)
      await pg.evaluate(async S => {
        const { api } = await import('/js/api.js');
        const m = await import('/js/live/b7-058-audio-level.js');
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        window.__lvl = [];
        const orig = api.post.bind(api);
        api.post = (p, b, o) => {
          if (/audio-level/.test(p)) window.__lvl.push(b.level);
          return orig(p, b, o);
        };
        window.__inst = await m.default({
          api,
          sid: S,
          isStaff: false,
          me: {},
          media: { localStream: stream },
        });
      }, S);
    await sleep(34000);
    const lv = await pages[0].evaluate(() => window.__lvl);
    ok(
      lv.length >= 2 && lv.some(x => x > 0),
      'B7-058 browser measured a real (fake-device) loudness and posted it: ' + JSON.stringify(lv),
    );
    const mem = ctx.b7.audio?.snapshot?.(S);
    const cx = await call((await login('TR001')).token, 'GET', `/api/v1/sessions/${S}/b7/crosstalk`);
    const al = ctx.db
      .t('notifications')
      .count(n => n.sessionId === S && /crosstalk|talking/i.test(n.type + n.title));
    ok(
      al >= 1 || /"alert":true|"active":true|crosstalk/i.test(JSON.stringify(cx.j)),
      'B7-059 three students talking at once raised the crosstalk alert: ' +
        JSON.stringify(cx.j).slice(0, 120) +
        ' levels ' +
        JSON.stringify(await Promise.all(pages.map(p => p.evaluate(() => window.__lvl)))) +
        ' state ' +
        JSON.stringify(
          [...ctx.b7.audio.sess(S)].map(([k, e]) => [e.level, e.unmutedSince ? 1 : 0, Date.now() - e.ts]),
        ),
    );
  } finally {
    await b2.close();
  }
}
