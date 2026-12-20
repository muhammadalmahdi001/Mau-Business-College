export default {
  id: 'media-profile',
  order: 33,
  codes: {
    'LC-111': ['B', 'Configurable low-bandwidth mode (class policy)'],
    'LC-110': ['B', 'Audio-only participation when policy permits'],
    'LC-113': ['B', 'Audio-first recovery profile when quality degrades'],
    'LC-112': [
      'P',
      'Video quality adapts via recommended profile from measured tier',
      'Client applies constraints; no simulcast/SFU adaptation',
    ],
  },
  init(ctx) {
    const prof = {
      good: { video: true, width: 640, height: 360, fps: 24, maxKbps: 600 },
      fair: { video: true, width: 320, height: 180, fps: 15, maxKbps: 250 },
      poor: { video: false, width: 0, height: 0, fps: 0, maxKbps: 0 },
    };
    ctx.route('GET', '/api/v1/sessions/:sid/media/profile', { need: 'member' }, r => {
      const tier = ['good', 'fair', 'poor'].includes(r.query.tier) ? r.query.tier : 'good';
      let p = { ...prof[r.cls.policy.lowBandwidth && tier === 'good' ? 'fair' : tier] };
      let audioOnly = !p.video;
      if (r.query.audioOnly === '1') {
        if (!r.cls.policy.audioOnlyAllowed) throw new ctx.HttpError(403, 'audio_only_not_permitted');
        audioOnly = true;
        p = { ...prof.poor };
      }
      return {
        tier,
        profile: p,
        audioOnly,
        lowBandwidth: r.cls.policy.lowBandwidth,
        audioOnlyAllowed: r.cls.policy.audioOnlyAllowed,
        advice: audioOnly ? 'Video paused to protect audio quality.' : null,
      };
    });
  },
};
