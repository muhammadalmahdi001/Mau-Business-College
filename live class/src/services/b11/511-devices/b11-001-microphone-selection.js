// B11-001: microphone selection. The browser lists microphones, the server remembers the person's choice (id and label) and returns the device to open when the list changes (LC-091).
import { multi, sget, act, F, prefs11 } from '../../../lib/b11.js';
import { inventory, pickDevice, audioConstraints } from '../../../../frontend/js/shared/devices.js';
export const resolveMic = (list, saved, opts) => {
  const inv = inventory(list);
  const pick = pickDevice(inv.microphone, saved, opts);
  return { ...pick, inventory: inv.microphone, labelsHidden: inv.labelsHidden };
};
export default multi({
  id: 'mic-selection',
  code: 'B11-001',
  group: 'devices11',
  order: 4101,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-device-select.js',
  limit:
    'TEST IN BROWSER: frontend/js/live/b11-device-select.js must list the real microphones in Chrome, Edge, Firefox and Safari, open the saved one, and switch the live track when another is chosen.',
  closes: {
    'LC-091': [
      'K',
      'Microphone list, remembered choice (id then label), fallback to default and live switching are built; the list and the switch need real hardware in a browser',
    ],
  },
  name: 'Microphone selection: saved choice, fallback order and live track switching',
  summary:
    'The browser lists microphones; the server keeps the choice by id and by label (ids change when site data is cleared) and answers which device to open. If the saved microphone is unplugged the system default is used and the person is told.',
  actions: [
    sget(
      'My saved microphone',
      '/api/v1/b11/devices/microphone',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin', 'student'] },
    ),
  ],
  routes(ctx) {
    const P = prefs11(ctx, 'mic');
    ctx.route(
      'GET',
      '/api/v1/b11/devices/microphone',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => ({
        result: {
          saved: P.get(r.user.id, { id: null, label: null }),
          constraints: audioConstraints({ deviceId: P.get(r.user.id, {}).id }),
        },
      }),
    );
    ctx.route(
      'PUT',
      '/api/v1/b11/devices/microphone',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.body, { id: 'str:1..300', label: 'str:0..200?' });
        P.set(r.user.id, { id: b.id, label: b.label || '', at: Date.now() });
        return { result: P.get(r.user.id) };
      },
    );
    ctx.route(
      'POST',
      '/api/v1/b11/devices/microphone/resolve',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.body, { devices: 'arr:0..64' });
        const out = resolveMic(b.devices, P.get(r.user.id, {}));
        return {
          result: {
            deviceId: out.device?.id || null,
            label: out.device?.label || null,
            reason: out.reason,
            notice:
              out.reason === 'default' || out.reason === 'first'
                ? 'Your saved microphone is not available, so “' + (out.device?.label || '') + '” is used.'
                : null,
            labelsHidden: out.labelsHidden,
            constraints: out.device ? audioConstraints({ deviceId: out.device.id }) : null,
          },
        };
      },
    );
  },
});
