// B3-121: estimates how many megabytes a student will use for a class (and what it costs on their bundle) from the actual media profiles, the number of video senders and the class length. Arithmetic is shown.
export default {
  id: 'data-cost-estimator',
  order: 180.4,
  group: 'comms',
  codes: {
    'B3-121': [
      'P',
      'Data cost estimator: MB per student per class from media profile bitrates',
      'planning estimate from configured maximum bitrates, not measured usage; real WebRTC use is usually lower and varies with motion',
    ],
  },
  ui: {
    scope: 'global',
    who: ['student', 'trainer', 'admin'],
    title: 'Data cost estimator',
    summary:
      "Mesh calls send your video to every other person and receive each sender's video, so cost grows with the number of videos on. Audio assumed 32 kbps per stream (Opus). Video bitrates are the configured caps: good 600 kbps, fair 250 kbps, poor audio-only. Bundle price is your own input.",
    actions: [
      {
        id: 'run',
        label: 'Estimate',
        method: 'GET',
        path: '/api/v1/b3/data-cost',
        fields: [
          { name: 'minutes', label: 'Class minutes', type: 'number', default: 60 },
          { name: 'participants', label: 'People in class', type: 'number', default: 21 },
          { name: 'videoSenders', label: 'People with video on', type: 'number', default: 2 },
          {
            name: 'tier',
            label: 'Quality tier',
            type: 'select',
            options: ['good', 'fair', 'poor'],
            default: 'fair',
          },
          { name: 'sendOwnVideo', label: 'My video on', type: 'checkbox', default: false },
          { name: 'ksPerGb', label: 'Bundle price KES per GB (optional)', type: 'number', optional: true },
        ],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const VID = { good: 600, fair: 250, poor: 0 },
      AUD = 32;
    ctx.route('GET', '/api/v1/b3/data-cost', { need: 'any' }, r => {
      const b = ctx.validate(r.query, {
        minutes: 'num:1..600',
        participants: 'int:2..21',
        videoSenders: 'int:0..21',
        tier: 'enum:good|fair|poor',
        sendOwnVideo: 'bool?',
        ksPerGb: 'num:1..100000?',
      });
      const others = b.participants - 1;
      const senders = Math.min(b.videoSenders, b.participants);
      const myVideo = !!b.sendOwnVideo && b.tier !== 'poor';
      const down = others * AUD + Math.min(senders - (myVideo ? 1 : 0), others) * VID[b.tier];
      const up = others * (AUD + (myVideo ? VID[b.tier] : 0));
      const mb = k => (k * 1000 * b.minutes * 60) / 8 / 1048576;
      const dMB = mb(down),
        uMB = mb(up),
        tot = dMB + uMB;
      return {
        downloadKbps: down,
        uploadKbps: up,
        downloadMB: ctx.kit.stats.round(dMB, 0),
        uploadMB: ctx.kit.stats.round(uMB, 0),
        totalMB: ctx.kit.stats.round(tot, 0),
        totalGB: ctx.kit.stats.round(tot / 1024, 2),
        costKES: b.ksPerGb ? ctx.kit.stats.round((tot / 1024) * b.ksPerGb, 0) : null,
        working: `down = ${others}×${AUD} audio + ${Math.max(0, Math.min(senders - (myVideo ? 1 : 0), others))}×${VID[b.tier]} video; up = ${others} copies of (${AUD}${myVideo ? ' + ' + VID[b.tier] : ''}) kbps (mesh: one copy per peer)`,
        tip: tot > 500 ? 'Audio-only or the fair tier cuts this sharply.' : null,
      };
    });
  },
};
