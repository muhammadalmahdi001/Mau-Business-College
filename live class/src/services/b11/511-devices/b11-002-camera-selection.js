// B11-002: camera selection with remembered choice and resolution tier (LC-092).
import { multi, sget, prefs11 } from '../../../lib/b11.js';
import { inventory, pickDevice, videoConstraints } from '../../../../frontend/js/shared/devices.js';
export const resolveCam = (list, saved, tier) => {
  const inv = inventory(list);
  const pick = pickDevice(inv.camera, saved, { avoidVirtual: true });
  return {
    ...pick,
    labelsHidden: inv.labelsHidden,
    constraints: pick.device ? videoConstraints({ deviceId: pick.device.id, tier }) : null,
  };
};
export default multi({
  id: 'cam-selection',
  code: 'B11-002',
  group: 'devices11',
  order: 4102,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-device-select.js',
  limit:
    'TEST IN BROWSER: with two cameras attached, choose each in turn in the pre-join screen and in a live class; the preview and the sent video must change without leaving the class.',
  closes: {
    'LC-092': [
      'K',
      'Camera list, remembered choice, resolution tier and live switching are built; needs real cameras in a browser',
    ],
  },
  name: 'Camera selection: saved choice, resolution tier and live switching',
  summary:
    'Remembers the chosen camera by id and by label and the video tier; answers which camera to open when the list changes, never preferring a virtual device.',
  actions: [
    sget(
      'My saved camera',
      '/api/v1/b11/devices/camera',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin', 'student'] },
    ),
  ],
  routes(ctx) {
    const P = prefs11(ctx, 'cam');
    const roles = ['trainer', 'admin', 'student'];
    ctx.route('GET', '/api/v1/b11/devices/camera', { need: 'any', roles }, r => ({
      result: P.get(r.user.id, { id: null, label: null, tier: 'med' }),
    }));
    ctx.route('PUT', '/api/v1/b11/devices/camera', { need: 'any', roles }, r => {
      const b = ctx.validate(r.body, { id: 'str:1..300', label: 'str:0..200?', tier: 'enum:low|med|high?' });
      return {
        result: P.set(r.user.id, { id: b.id, label: b.label || '', tier: b.tier || 'med', at: Date.now() }),
      };
    });
    ctx.route('POST', '/api/v1/b11/devices/camera/resolve', { need: 'any', roles }, r => {
      const b = ctx.validate(r.body, { devices: 'arr:0..64' });
      const s = P.get(r.user.id, { tier: 'med' });
      const o = resolveCam(b.devices, s, s.tier);
      return {
        result: {
          deviceId: o.device?.id || null,
          label: o.device?.label || null,
          reason: o.reason,
          constraints: o.constraints,
          labelsHidden: o.labelsHidden,
        },
      };
    });
  },
});
