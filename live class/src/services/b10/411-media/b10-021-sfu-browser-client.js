// B10-021: the browser side of the media server: the room uses the media server when the platform says so and falls back to direct connections when it is lost (LC-089, LC-090, LC-112, LC-148).
import fs from 'node:fs';
import path from 'node:path';
import { multi, sget } from '../../../lib/b10.js';
export default multi({
  id: 'sfu-browser-client',
  code: 'B10-021',
  group: 'media10',
  order: 4021,
  who: ['member'],
  st: 'K',
  closes: {
    'LC-112': [
      'K',
      'Video quality adapts through the media server: simulcast layers are published and each viewer receives the layer its connection can carry',
    ],
    'LC-148': [
      'K',
      "Screen sharing is published through the media server as its own source, with the platform's sharing state unchanged",
    ],
    'LC-089': ['K', 'Browser client for media-server audio is written and wired into the room panel'],
    'LC-090': ['K', 'Browser client for media-server video is written and wired into the room panel'],
  },
  limit:
    'THE ROOM-PANEL WIRING AND FALL-BACK ARE TESTED IN REAL CHROMIUM AGAINST A STAND-IN OF THE CLIENT LIBRARY; THE REAL LIBRARY AND A REAL MEDIA SERVER HAVE NOT RUN HERE (no package registry was reachable). Operator: (1) run  sh deploy/fetch-vendor.sh  on the server once: it downloads the pinned livekit-client browser build into frontend/vendor/ and records its SHA-256 in deploy/vendor.lock (later runs verify it); (2) start a LiveKit server and set LC_SFU_URL, LC_SFU_KEY, LC_SFU_SECRET; (3) choose the sfu mode in the media settings; (4) join a class from two computers and confirm both see each other and the status page shows “media server: active”.',
  name: 'Media-server browser client: simulcast publishing, per-viewer quality, screen share and automatic fall-back to mesh',
  summary:
    "When the platform's effective provider is the media server, the classroom panel loads the media-server client instead of building peer-to-peer connections: it asks for a join token (rights per source), connects, publishes the allowed microphone and camera tracks with simulcast (two lower layers plus the capture size) and dynacast, subscribes with adaptive streams so each viewer gets the layer its screen and connection need, shows remote tracks in the same tiles, publishes screen share as its own source, and shows reconnect and weak-connection notices. If the media server disconnects, the panel switches the class back to direct connections by itself. The library file is fetched once by deploy/fetch-vendor.sh because this server image has no package registry access.",
  actions: [
    sget(
      'Client status',
      '/api/v1/b10/media/client-config',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['member'] },
    ),
  ],
  routes(ctx) {
    const vend = path.join(ctx.cfg.frontendDir, 'vendor', 'livekit-client.esm.mjs');
    ctx.route('GET', '/api/v1/b10/media/client-config', { need: 'any' }, () => {
      const present = fs.existsSync(vend);
      const eff = ctx.b10?.mediaEffective?.() || { effective: 'mesh', configured: 'mesh' };
      return {
        result: {
          configured: eff.configured,
          effective: eff.effective,
          vendorPresent: present,
          vendorUrl: '/vendor/livekit-client.esm.mjs',
          status:
            eff.effective === 'sfu'
              ? present
                ? 'media server: active'
                : 'media server selected but the client library is not installed: run deploy/fetch-vendor.sh'
              : 'direct connections (mesh)',
        },
      };
    });
  },
});
