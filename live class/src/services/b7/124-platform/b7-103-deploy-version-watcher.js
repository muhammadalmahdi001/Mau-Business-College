// B7-103: when a new version of the app is deployed, open pages notice within minutes and offer a reload instead of running stale code.
import { svc, get, kv, frontendManifest } from '../../../lib/b7.js';
export default svc({
  id: 'deploy-version-watcher',
  code: 'B7-103',
  group: 'platform7',
  order: 985,
  who: ['student', 'trainer', 'admin'],
  st: 'B',
  liveGlobal: 'live/b7-103-version-watch.js',
  name: 'Deploy version watcher: open pages are told to reload when a new version is deployed',
  summary:
    'GET /api/v1/b7/platform/version (public) returns a fingerprint of all front-end files and the server start time. The page remembers the first value and checks again every 5 minutes and whenever the tab becomes visible; if it changed, a bar offers “Reload”. It never reloads by itself, so nobody loses their place in a live class.',
  actions: [get('Current version', '/api/v1/b7/platform/version', kv(), { auto: true, who: ['admin'] })],
  init(ctx) {
    const started = Date.now();
    let cache = null;
    ctx.route('GET', '/api/v1/b7/platform/version', { public: true }, () => {
      if (!cache || Date.now() - cache.at > 20000)
        cache = {
          at: Date.now(),
          v: (ctx.b7?.manifest ? ctx.b7.manifest() : frontendManifest(ctx.cfg.frontendDir)).version,
        };
      return { version: cache.v, serverStartedAt: started };
    });
  },
});
