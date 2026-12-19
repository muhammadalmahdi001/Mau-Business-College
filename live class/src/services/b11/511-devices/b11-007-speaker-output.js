// B11-007: speaker test tone and output device selection (setSinkId) (LC-097).
import { multi, sget, prefs11 } from '../../../lib/b11.js';
import { toneSpec, inventory, pickDevice } from '../../../../frontend/js/shared/devices.js';
export default multi({
  id: 'speaker-output',
  code: 'B11-007',
  group: 'devices11',
  order: 4107,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-device-select.js',
  limit:
    'TEST IN BROWSER: with headphones and speakers attached, choose each output, play the tone, and confirm it comes from the chosen one (Chrome and Edge support setSinkId; Firefox and Safari should show “uses the system output”).',
  closes: {
    'LC-097': [
      'K',
      'Test tone specification, remembered output device and setSinkId application are built; needs real outputs in a browser',
    ],
  },
  name: 'Speaker test tone with output device selection',
  summary:
    'Gives the page a tone specification (frequency, length, fade, safe gain), remembers the chosen output device, and says whether this browser can switch output at all.',
  actions: [
    sget(
      'My output device',
      '/api/v1/b11/devices/speaker',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin', 'student'] },
    ),
  ],
  routes(ctx) {
    const P = prefs11(ctx, 'speaker');
    const roles = ['trainer', 'admin', 'student'];
    ctx.route('GET', '/api/v1/b11/devices/speaker', { need: 'any', roles }, r => ({
      result: { saved: P.get(r.user.id, { id: null, label: null }), tone: toneSpec({}) },
    }));
    ctx.route('PUT', '/api/v1/b11/devices/speaker', { need: 'any', roles }, r => {
      const b = ctx.validate(r.body, { id: 'str:1..300', label: 'str:0..200?' });
      return { result: P.set(r.user.id, { id: b.id, label: b.label || '', at: Date.now() }) };
    });
    ctx.route('POST', '/api/v1/b11/devices/speaker/resolve', { need: 'any', roles }, r => {
      const b = ctx.validate(r.body, { devices: 'arr:0..64', canSetSink: 'bool?' });
      if (b.canSetSink === false)
        return {
          result: {
            deviceId: null,
            reason: 'browser_uses_system_output',
            notice:
              'This browser plays sound through the system output. Change it in your computer’s sound settings.',
          },
        };
      const o = pickDevice(inventory(b.devices).speaker, P.get(r.user.id, {}));
      return { result: { deviceId: o.device?.id || null, label: o.device?.label || null, reason: o.reason } };
    });
  },
});
