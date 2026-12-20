// B11-003: camera and microphone permission state: what the browser reports, what it means, what to do (LC-093).
import { multi, sget, b11t } from '../../../lib/b11.js';
import { permissionAdvice, classifyBrowser } from '../../../../frontend/js/shared/devices.js';
const STATES = 'granted|denied|prompt|unsupported';
export default multi({
  id: 'permission-state',
  code: 'B11-003',
  group: 'devices11',
  order: 4103,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-permission-banner.js',
  limit:
    'TEST IN BROWSER: block, then allow, the camera and microphone in site settings while the page is open; the banner must change without a reload (navigator.permissions change event) in Chrome, Edge, Firefox and Safari.',
  closes: {
    'LC-093': [
      'K',
      'Permission state banner with per-browser instructions and a stored history; needs real permission prompts in browsers',
    ],
  },
  name: 'Camera and microphone permission state with per-browser instructions',
  summary:
    'The page reports each permission state; the server answers with plain-language steps that depend on the browser and phone, and keeps a count of blocked permissions for the trainer’s room-health view.',
  actions: [
    sget(
      'Blocked permissions in the room',
      '/api/v1/sessions/:sid/b11/permission-summary',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route(
      'POST',
      '/api/v1/b11/permissions/report',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.body, {
          camera: 'enum:' + STATES,
          microphone: 'enum:' + STATES,
          sid: 'str:1..64?',
          userAgent: 'str:0..400?',
        });
        const br = classifyBrowser(b.userAgent || r.headers['user-agent'] || '');
        const rows = T('permission_reports');
        const prev = rows.find(x => x.userId === r.user.id && x.sid === (b.sid || null));
        const rec = {
          userId: r.user.id,
          sid: b.sid || null,
          camera: b.camera,
          microphone: b.microphone,
          browser: br.family,
          os: br.os,
          ts: Date.now(),
        };
        if (prev) rows.update(prev.id, rec);
        else rows.insert(rec);
        return {
          result: {
            camera: permissionAdvice(b.camera, 'camera', br),
            microphone: permissionAdvice(b.microphone, 'microphone', br),
            browser: br,
          },
        };
      },
    );
    ctx.route('GET', '/api/v1/sessions/:sid/b11/permission-summary', { need: 'staff' }, r => {
      const rows = T('permission_reports').where(x => x.sid === r.session.id);
      const blocked = k =>
        rows
          .filter(x => x[k] === 'denied')
          .map(x => ({ userId: x.userId, name: ctx.kit.userName(x.userId) }));
      return {
        result: {
          reported: rows.length,
          microphoneBlocked: blocked('microphone'),
          cameraBlocked: blocked('camera'),
        },
      };
    });
  },
});
