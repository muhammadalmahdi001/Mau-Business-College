// B9-123: bandwidth arithmetic for mesh and relay (SFU) media, a recommendation, and a decision-record text (LC-536).
import { multi, sget, round, textOut } from '../../../lib/b9.js';
export const plan = ({ students = 30, publishers = 2, kbps = 600, uplinkKbps = 2000, recording = false }) => {
  const N = students + publishers,
    subs = N - 1;
  const mesh = {
    name: 'Mesh (every browser sends to every other)',
    perPublisherUplinkKbps: subs * kbps,
    serverEgressMbps: 0,
    publisherFits: subs * kbps <= uplinkKbps * 0.8,
  };
  const sfu = {
    name: 'Relay / SFU (each publisher sends once)',
    perPublisherUplinkKbps: kbps,
    serverEgressMbps: round((publishers * kbps * (N - publishers)) / 1000, 1),
    publisherFits: kbps <= uplinkKbps * 0.8,
  };
  const maxMesh = Math.max(0, Math.floor((uplinkKbps * 0.8) / kbps) + 1);
  const rec = recording
    ? 'Recording is server-side only with a relay; with mesh the lead’s browser records, which a weak laptop may not sustain.'
    : 'Recording is not required, so mesh is not excluded by it.';
  const pick = mesh.publisherFits && publishers <= 2 ? 'mesh' : 'sfu';
  return {
    options: [mesh, sfu],
    maxMeshParticipants: maxMesh,
    recommendation: pick,
    reasoning:
      pick === 'mesh'
        ? `With ${publishers} publisher(s) and ${students} watchers, each publisher needs ${mesh.perPublisherUplinkKbps} kbps up, which fits ${uplinkKbps} kbps with headroom. No media server is required. ${rec}`
        : `A publisher would need ${mesh.perPublisherUplinkKbps} kbps up in mesh but has ${uplinkKbps} kbps. A relay needs ${sfu.perPublisherUplinkKbps} kbps up and about ${sfu.serverEgressMbps} Mbps of server egress. ${rec}`,
  };
};
const q = r => ({
  students: +r.query.students || 30,
  publishers: +r.query.publishers || 2,
  kbps: +r.query.kbps || 600,
  uplinkKbps: +r.query.uplinkKbps || 2000,
  recording: /^(1|true|yes)$/i.test(r.query.recording || ''),
});
export default multi({
  id: 'media-architecture-decision',
  code: 'B9-123',
  group: 'cap9',
  order: 2123,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-536': [
      'B',
      'Mesh and relay bandwidth arithmetic produce a reasoned recommendation and a decision record to file',
    ],
  },
  name: 'Media architecture decision: mesh or relay, with the arithmetic shown',
  summary:
    'Give the number of students, simultaneous publishers (cameras or screen shares), the stream bitrate, the weakest publisher’s uplink and whether server-side recording is required. The tool computes what each publisher must upload under mesh and under a relay, the relay’s server egress, the largest class mesh can carry, and recommends one with the reasoning. The decision record download is plain text to file with the project papers.',
  actions: [
    sget(
      'Calculate',
      '/api/v1/b9/cap/media-architecture',
      {
        type: 'table',
        rows: 'options',
        cols: [
          { key: 'name', label: 'Option' },
          { key: 'perPublisherUplinkKbps', label: 'Publisher uplink (kbps)' },
          { key: 'serverEgressMbps', label: 'Server egress (Mbps)' },
          { key: 'publisherFits', label: 'Fits uplink' },
        ],
        note: 'reasoning',
      },
      {
        auto: true,
        who: ['admin'],
        fields: [
          { name: 'students', label: 'Students', type: 'number', default: 30, optional: true },
          { name: 'publishers', label: 'Publishers', type: 'number', default: 2, optional: true },
          { name: 'kbps', label: 'Stream kbps', type: 'number', default: 600, optional: true },
          {
            name: 'uplinkKbps',
            label: 'Weakest uplink (kbps)',
            type: 'number',
            default: 2000,
            optional: true,
          },
          { name: 'recording', label: 'Server recording needed (yes/no)', type: 'text', optional: true },
        ],
      },
    ),
    sget(
      'Decision record',
      '/api/v1/b9/cap/media-architecture/record',
      { type: 'download', file: 'media-architecture-decision.txt' },
      {
        who: ['admin'],
        fields: [
          { name: 'students', label: 'Students', type: 'number', optional: true },
          { name: 'publishers', label: 'Publishers', type: 'number', optional: true },
        ],
      },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b9/cap/media-architecture', { need: 'admin' }, r => plan(q(r)));
    ctx.route('GET', '/api/v1/b9/cap/media-architecture/record', { need: 'admin' }, r => {
      const i = q(r),
        p = plan(i);
      return textOut(
        'media-architecture-decision.txt',
        `DECISION RECORD — MEDIA ARCHITECTURE\nDate: ${new Date().toISOString().slice(0, 10)}\nInputs: ${JSON.stringify(i)}\n\nOptions:\n${p.options.map(o => `- ${o.name}: publisher uplink ${o.perPublisherUplinkKbps} kbps; server egress ${o.serverEgressMbps} Mbps; fits uplink: ${o.publisherFits}`).join('\n')}\n\nLargest class mesh can carry at this bitrate: ${p.maxMeshParticipants}\nDecision: ${p.recommendation.toUpperCase()}\nReasoning: ${p.reasoning}\n\nReview this record when class size, bitrate or the weakest uplink changes.\n`,
      );
    });
  },
});
