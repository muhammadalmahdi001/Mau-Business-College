// B11-024: the single-page app is checked as a whole: every module it imports exists, and a manifest with integrity hashes is published for the offline cache (LC-011).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { multi, sget } from '../../../lib/b11.js';
const IMPORT =
  /(?:import\s+(?:[^'"()]*?\sfrom\s*)?|export\s+[^'"()]*?\sfrom\s*|import\s*\()\s*(['"])([^'"]+)\1/g;
export function walkFiles(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkFiles(p, base));
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}
// walks the static import graph from the entry modules; dynamic imports built from variables cannot be followed and are listed separately
export function moduleGraph(root, entries = ['js/app.js']) {
  const seen = new Set(),
    missing = [],
    dynamicOnly = [];
  const queue = [...entries];
  while (queue.length) {
    const rel = queue.shift();
    if (seen.has(rel)) continue;
    seen.add(rel);
    const file = path.join(root, rel);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      missing.push({ module: rel });
      continue;
    }
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(IMPORT)) {
      let spec = m[2];
      if (!/^(\.|\/)/.test(spec)) continue;
      if (/\$\{|\+/.test(spec)) continue;
      if (spec.endsWith('/')) {
        if (!dynamicOnly.includes(rel)) dynamicOnly.push(rel);
        continue;
      }
      const target = spec.startsWith('/')
        ? spec.slice(1)
        : path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
      if (!seen.has(target)) {
        if (!fs.existsSync(path.join(root, target)) || !fs.statSync(path.join(root, target)).isFile())
          missing.push({ module: target, from: rel });
        else queue.push(target);
      }
    }
    if (/import\(\s*['"]\/js\/'\s*\+|import\(\s*[a-z]/.test(src)) dynamicOnly.push(rel);
  }
  return { reached: [...seen].filter(x => !missing.some(m => m.module === x)).sort(), missing, dynamicOnly };
}
export function manifest(root) {
  const files = walkFiles(root)
    .filter(f => /\.(js|css|html)$/.test(f))
    .sort();
  return files.map(f => {
    const buf = fs.readFileSync(path.join(root, f));
    return {
      path: '/' + f,
      bytes: buf.length,
      integrity: 'sha384-' + crypto.createHash('sha384').update(buf).digest('base64'),
    };
  });
}
export default multi({
  id: 'spa-integrity',
  code: 'B11-024',
  group: 'room11',
  order: 4124,
  who: ['admin'],
  st: 'K',
  live: undefined,
  limit:
    'TEST IN BROWSER: load the app in Chrome, Edge, Firefox and Safari inside the portal frame and walk login, dashboard, class, replay; the browser console must stay free of module errors.',
  closes: {
    'LC-011': [
      'K',
      'Module-graph check (every import resolves), published integrity manifest and embed headers check are built and tested; rendering in the portal needs real browsers',
    ],
  },
  name: 'Single-page app integrity: module graph check and integrity manifest',
  summary:
    'Walks every module the app imports and reports any that do not exist (a broken import is a blank page in a browser), lists the dynamic imports that cannot be followed, and publishes a manifest of every asset with a SHA-384 integrity value for the offline cache and for embedding in the portal.',
  actions: [
    sget(
      'Check the app',
      '/api/v1/b11/spa/check',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const root = () => path.resolve(ctx.cfg.frontendDir);
    ctx.route('GET', '/api/v1/b11/spa/check', { need: 'admin' }, () => {
      const g = moduleGraph(root(), ['js/app.js', 'js/embed.js']);
      return {
        result: {
          ok: g.missing.length === 0,
          modulesReached: g.reached.length,
          missing: g.missing,
          dynamicImportsNotFollowed: g.dynamicOnly,
          embedHeaders: {
            frameAncestors:
              ctx.secHeaders['content-security-policy']?.match(/frame-ancestors[^;]*/)?.[0] || null,
          },
        },
      };
    });
    ctx.route('GET', '/api/v1/b11/spa/manifest', { public: true }, () => ({
      version: 1,
      generatedAt: Date.now(),
      assets: manifest(root()),
    }));
  },
});
