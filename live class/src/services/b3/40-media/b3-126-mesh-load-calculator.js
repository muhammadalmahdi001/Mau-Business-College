// B3-126: computes the load a full-mesh call puts on each browser (peer connections, upload streams) for the class as it is right now, and compares the trainer's required upload with the lowest measured throughputs reported by students.
export default {
  id: 'mesh-load-calculator',
  order: 190.2,
  group: 'media',
  codes: {
    'B3-126': [
      'P',
      'Mesh load calculator: peer connections and per-client upload need vs measured throughput',
      'assumes configured bitrate caps; measured kbps is whatever the client stats report and is only a rough capacity signal',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Mesh load',
    summary:
      'In a mesh every browser keeps one connection to each other person: n(n−1)/2 connections in total, n−1 per person. Upload need = (n−1) × stream bitrate for anyone sending video. This compares that with measured throughput samples and tells you the number of videos the class can safely carry.',
    actions: [
      {
        id: 'run',
        label: 'Calculate now',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/mesh-load',
        fields: [
          { name: 'videoKbps', label: 'Video kbps per stream', type: 'number', default: 250, optional: true },
        ],
        auto: true,
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const AUD = 32;
    ctx.route('GET', '/api/v1/sessions/:sid/b3/mesh-load', { need: 'teaching' }, r => {
      const b = ctx.validate(r.query, { videoKbps: 'num:50..3000?' });
      const v = b.videoKbps ?? 250;
      const n = ctx.db.t('memberships').count(m => m.sessionId === r.session.id && m.state === 'active');
      const others = Math.max(0, n - 1);
      const q = ctx.db
        .t('quality')
        .where(x => x.sessionId === r.session.id && x.ts > Date.now() - 300000 && x.kbps > 0);
      const lastBy = new Map();
      for (const x of q.sort((a, c) => a.ts - c.ts)) lastBy.set(x.userId, x.kbps);
      const k = [...lastBy.values()];
      const need = others * (AUD + v),
        audioOnly = others * AUD;
      const p25 = k.length >= 4 ? ctx.kit.stats.quantile(k, 0.25) : null;
      const maxVideos = p25 ? Math.max(0, Math.floor((p25 / Math.max(1, others) - AUD) / v)) : null;
      return {
        activeParticipants: n,
        peerConnectionsTotal: (n * (n - 1)) / 2,
        connectionsPerBrowser: others,
        uploadWithVideoKbps: need,
        uploadAudioOnlyKbps: audioOnly,
        measuredSamples: k.length,
        measuredP25Kbps: p25 === null ? 'need ≥4 samples' : Math.round(p25),
        guidance:
          p25 === null
            ? 'Not enough throughput samples yet.'
            : need > p25
              ? `A video sender needs ~${need} kbps but a quarter of students measure under ${Math.round(p25)} kbps: keep videos to audio-first.`
              : 'Measured throughput covers a video sender.',
        suggestedMaxSimultaneousVideo: maxVideos,
        note: 'Mesh is not an SFU: every extra video multiplies upload for the sender.',
      };
    });
  },
};
