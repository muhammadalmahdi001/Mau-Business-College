// B7-100: the app’s own files are kept on the device so the app opens, and says clearly that it is offline, when the network is gone.
import { svc, get, kv, frontendManifest } from '../../../lib/b7.js';
export default svc({
  id: 'offline-app-shell',
  code: 'B7-100',
  group: 'platform7',
  order: 982,
  who: ['student', 'trainer', 'admin'],
  st: 'B',
  liveGlobal: 'live/b7-100-offline-banner.js',
  name: 'Offline app shell: pages and scripts cached on the device, with an offline banner',
  summary:
    'A service worker caches every front-end file listed by the public manifest (path and fingerprint) when it installs; a new deployment changes the manifest version, which installs a fresh cache and drops the old one. Pages are fetched network-first with the cached copy as fallback; scripts and styles cache-first. Nothing from /api/ is ever cached.',
  actions: [
    get(
      'Cached files',
      '/api/v1/b7/platform/shell-manifest',
      {
        type: 'table',
        rows: 'files',
        cols: [
          { key: 'path', label: 'File' },
          { key: 'bytes', label: 'Bytes' },
          { key: 'sha1', label: 'Fingerprint' },
        ],
        note: 'version',
      },
      { auto: true },
    ),
  ],
  init(ctx) {
    let cache = null;
    const man = () => {
      const s = Date.now();
      if (!cache || s - cache.at > 30000)
        cache = { at: s, m: frontendManifest(ctx.cfg.frontendDir || ctx.cfg.root + '/frontend') };
      return cache.m;
    };
    ctx.b7 = ctx.b7 || {};
    ctx.b7.manifest = man;
    ctx.route('GET', '/api/v1/b7/platform/shell-manifest', { public: true }, () => {
      const m = man();
      return { version: m.version, files: m.files.filter(f => !/^\/sw(-|\.)/.test(f.path)) };
    });
  },
});
