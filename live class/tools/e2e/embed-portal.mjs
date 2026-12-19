// Portal integration check: a stand-in portal page on ANOTHER origin embeds the live class with the shipped SDK.
// The portal server mints the token with the integration key (never the browser), the iframe signs in by postMessage.
// Usage: node tools/e2e/embed-portal.mjs      (needs Playwright with Chromium: `npm i playwright` or the Python one on PATH)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const KEY = 'embed-test-key-0123456789';
const PORTAL_PORT = 4310;
process.env.LC_ORIGINS = `http://127.0.0.1:${PORTAL_PORT}`;
process.env.LC_INTEGRATION_KEY = KEY;
const { boot } = await import('../../server.js');
const { seedHistory, makeLive } = await import('../lib/seed.js');
const ctx = await boot({ port: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lc-embed-')) });
seedHistory(ctx);
const live = makeLive(ctx, ['ST001', 'ST002']);
const base = `http://127.0.0.1:${ctx.port}`;
const sdk = fs.readFileSync(new URL('../../integration/portal-sdk/measur-live.js', import.meta.url), 'utf8');

// The stand-in portal: serves a page, the SDK file, and a server-side token route.
const portal = http.createServer(async (q, res) => {
  if (q.url === '/sdk.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' });
    return res.end(sdk);
  }
  if (q.url.startsWith('/token')) {
    const ext = new URL(q.url, 'http://x').searchParams.get('u');
    const r = await fetch(base + '/api/v1/b4/embed/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-integration-key': KEY },
      body: JSON.stringify({ externalId: ext }),
    });
    res.writeHead(r.status, { 'content-type': 'application/json' });
    return res.end(await r.text());
  }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<!doctype html><div id="host"></div><script type="module">
    import { mountMeasurLive } from '/sdk.js';
    window.__ready = false;
    mountMeasurLive(document.getElementById('host'), { baseUrl: ${JSON.stringify(base)}, sessionId: ${JSON.stringify(live.session.id)}, getToken: async () => (await (await fetch('/token?u=ST001')).json()).token, onReady: () => { window.__ready = true; }, onError: e => { window.__err = String(e); } });
  </script>`);
});
await new Promise(ok => portal.listen(PORTAL_PORT, '127.0.0.1', ok));

let failed = 0;
const ok = (c, m) => {
  console.log((c ? 'ok       ' : 'FAIL     ') + m);
  if (!c) failed++;
};
let browser;
try {
  // 1. headers: framing allowed for exactly the portal origin, not blanket
  const h = await fetch(base + '/');
  const csp = h.headers.get('content-security-policy') || '';
  ok(
    /frame-ancestors 'self' http:\/\/127\.0\.0\.1:4310(;|$)/.test(csp) && !h.headers.get('x-frame-options'),
    'framing is allowed for the portal origin only: ' + (csp.match(/frame-ancestors[^;]*/) || ['none'])[0],
  );
  // 2. token route refuses a wrong key and admin accounts
  const bad = await fetch(base + '/api/v1/b4/embed/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-integration-key': 'wrong' },
    body: JSON.stringify({ externalId: 'ST001' }),
  });
  ok(
    bad.status === 401 || bad.status === 403,
    'token request with a wrong key is refused (' + bad.status + ')',
  );
  const adm = await fetch(base + '/api/v1/b4/embed/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-integration-key': KEY },
    body: JSON.stringify({ externalId: 'ADM001' }),
  });
  ok(adm.status >= 400, 'administrators cannot be embedded (' + adm.status + ')');
  // 3. real browser
  const { chromium } = createRequire(import.meta.url)('playwright');
  browser = await chromium.launch();
  const pg = await (await browser.newContext({ permissions: ['camera', 'microphone'] })).newPage();
  const errs = [];
  pg.on('pageerror', e => errs.push(e.message));
  await pg.goto(`http://127.0.0.1:${PORTAL_PORT}/`);
  await pg
    .waitForFunction(() => window.__ready === true || window.__err, null, { timeout: 15000 })
    .catch(() => {});
  ok(
    await pg.evaluate(() => window.__ready === true),
    'the SDK delivered the token to the frame (measur.ready -> measur.auth)',
  );
  const frame = pg.frames().find(f => f.url().startsWith(base));
  ok(!!frame, 'the live class loaded inside the portal page');
  let signedIn = false;
  if (frame)
    signedIn = await frame
      .waitForSelector('.shell, main', { timeout: 15000 })
      .then(() => true)
      .catch(() => false);
  ok(signedIn, 'the frame is signed in as the portal user and shows the class room or app shell');
  const me = frame
    ? await frame
        .evaluate(() => (localStorage.getItem('lc_token') ? 'token-stored' : 'none'))
        .catch(() => 'error')
    : 'noframe';
  ok(me === 'token-stored', 'the frame holds a session token');
  ok(errs.length === 0, 'no page errors on the portal page: ' + errs.slice(0, 2).join('|'));
  // 4. a page on an origin that is NOT listed cannot frame it
  const other = http.createServer((q, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<iframe id=f src="${base}/"></iframe>`);
  });
  await new Promise(o => other.listen(4311, '127.0.0.1', o));
  const pg2 = await browser.newPage();
  await pg2.goto('http://127.0.0.1:4311/');
  await pg2.waitForTimeout(1500);
  const loaded = pg2.frames().some(f => f.url().startsWith(base) && f.url() !== 'about:blank');
  const blockedContent = await Promise.all(
    pg2
      .frames()
      .filter(f => f !== pg2.mainFrame())
      .map(f => f.content().catch(() => '')),
  ).then(a => a.every(x => !x.includes('id="app"')));
  ok(!loaded || blockedContent, 'an unlisted origin cannot embed the live class');
  other.close();
} catch (e) {
  console.log('FAIL     crashed: ' + e.message);
  failed++;
} finally {
  await browser?.close();
  portal.close();
  await ctx.stop();
}
console.log(failed ? `embed-portal: ${failed} failed` : 'embed-portal: all passed');
process.exit(failed ? 1 : 0);
