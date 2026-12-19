// B11-006: microphone input level test: measured levels in, plain verdict out (LC-096).
import { multi } from '../../../lib/b11.js';
import { micVerdict } from '../../../../frontend/js/shared/devices.js';
export default multi({
  id: 'mic-level-test',
  code: 'B11-006',
  group: 'devices11',
  order: 4106,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-prejoin-test.js',
  limit:
    'TEST IN BROWSER: speak into a real microphone; the meter must move, a muted microphone must read “silent”, and shouting into the glass must read “clipping”.',
  closes: {
    'LC-096': [
      'K',
      'Level readings are judged for silent, too quiet, clipping and good; the readings come from a real microphone through an AnalyserNode in a browser',
    ],
  },
  name: 'Microphone level test: silent, too quiet, distorted or good',
  summary:
    'The page measures level (RMS, peak, clipping) with an AnalyserNode for about three seconds and sends the readings; the server decides and returns a message the person can act on.',
  actions: [],
  routes(ctx) {
    ctx.route(
      'POST',
      '/api/v1/b11/devices/microphone/judge',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.body, { readings: 'arr:1..60' });
        const rs = b.readings.map(x => ({
          n: Number(x.n) || 0,
          rms: Number(x.rms) || 0,
          peak: Number(x.peak) || 0,
          dbfs: x.dbfs === null || x.dbfs === undefined ? -Infinity : Number(x.dbfs),
          clipping: !!x.clipping,
          silent: !!x.silent,
        }));
        return { result: micVerdict(rs) };
      },
    );
  },
});
