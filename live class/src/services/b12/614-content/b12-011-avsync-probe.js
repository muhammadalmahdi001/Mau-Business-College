// B12-011 (LC-247): the browser-side audio/video sync measurement that feeds B9-129. The calculation is tested in Node (tools/tests12/27-content.js); the part that reads RTCPeerConnection statistics in a real browser is black box here.
import { multi, sget } from '../../../lib/b12.js';
export default multi({
  id: 'avsync-probe',
  code: 'B12-011',
  group: 'content12',
  order: 6011,
  scope: 'session',
  who: ['member'],
  st: 'K',
  liveGlobal: 'live/b12-avsync-probe.js',
  closes: {
    'LC-247': [
      'K',
      'Audio and video synchronisation is measured in each viewer’s browser from receive-path statistics and reported to the staff sync page (B9-129); the calculation, median and reporting are tested; reading real peer-connection statistics has not been run in a browser here',
    ],
  },
  name: 'Audio/video sync probe (browser)',
  limit:
    'The calculation and the report to the server are tested with synthetic statistics. Reading real RTCPeerConnection statistics needs a browser and a media session and has not been run here.',
  summary:
    'Each viewer’s browser compares how long sound and picture take through its receive path (jitter buffer plus decoding) every few seconds, keeps the middle value of ten samples and reports it. Staff see, per learner, whether the picture is late or early compared with the sound, using the broadcast standard of at most 45 ms early or 125 ms late.',
  actions: [
    sget(
      'Sync report for staff',
      '/api/v1/b9/cap/av-sync',
      { type: 'table', path: 'rows' },
      { who: ['staff'], auto: false },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b12/avsync/config', { need: 'access' }, () => ({
      intervalMs: 3000,
      samplesPerReport: 10,
      limits: { audioAheadMs: 45, audioBehindMs: 125 },
      module: 'live/b12-avsync-probe.js',
    }));
  },
});
