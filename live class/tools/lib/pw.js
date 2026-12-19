// Real-browser helper (Chromium via Playwright). Playwright is a dev-only tool: it is NOT a dependency of the product.
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
export const hasBrowser = () => {
  try {
    req('playwright');
    return true;
  } catch {
    return false;
  }
};
export async function launch() {
  const { chromium } = req('playwright');
  return chromium.launch();
}
// Opens `urlPath` in a fresh browser context already signed in as `ext` (portal id). Returns { page, errors, ctx }; errors collects uncaught page errors and console errors.
export async function pageAs(T, br, ext, urlPath = '/', o = {}) {
  const lg = await T.login(ext);
  const ctx = await br.newContext(o.context || {});
  await ctx.addInitScript(t => {
    try {
      localStorage.setItem('lc_token', t);
    } catch {}
  }, lg.token);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });
  await page.goto(T.base + urlPath, { waitUntil: o.waitUntil || 'load' });
  return { page, errors, ctx, token: lg.token };
}
