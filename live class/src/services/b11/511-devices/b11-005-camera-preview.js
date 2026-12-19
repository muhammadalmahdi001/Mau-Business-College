// B11-005: camera preview before joining: judges the sampled frame (black, white, frozen, dark) (LC-095).
import { multi, sget } from '../../../lib/b11.js';
import { lumaStats, cameraVerdict } from '../../../../frontend/js/shared/devices.js';
export const judgeFrames = frames => {
  let prev = null,
    last = null;
  for (const g of frames) {
    const s = lumaStats(g);
    last = {
      ...cameraVerdict(s, prev),
      mean: Math.round(s.mean * 10) / 10,
      stdev: Math.round(s.stdev * 10) / 10,
    };
    prev = s;
  }
  return last || { ok: false, code: 'no_frame', message: 'No picture arrived from the camera.' };
};
export default multi({
  id: 'camera-preview',
  code: 'B11-005',
  group: 'devices11',
  order: 4105,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-prejoin-test.js',
  limit:
    'TEST IN BROWSER: the preview must show the real camera, flag a covered lens as “black”, and a frozen virtual camera as “frozen”.',
  closes: {
    'LC-095': [
      'K',
      'Preview judging (black, white, frozen, dark frame) is built and unit-tested; showing the live preview needs a real camera in a browser',
    ],
  },
  name: 'Camera preview with frame check: black, white, frozen and dark pictures are detected',
  summary:
    'The page samples a small grayscale grid from the preview twice a second and sends two or three samples; the server returns a plain verdict so a covered lens or a stuck virtual camera is caught before the class.',
  actions: [],
  routes(ctx) {
    ctx.route(
      'POST',
      '/api/v1/b11/devices/camera/judge',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.body, { frames: 'arr:1..6' });
        if (b.frames.some(f => !Array.isArray(f) || f.length > 4096 || f.some(v => typeof v !== 'number')))
          throw new ctx.HttpError(400, 'frames_must_be_number_arrays');
        return { result: judgeFrames(b.frames) };
      },
    );
  },
});
