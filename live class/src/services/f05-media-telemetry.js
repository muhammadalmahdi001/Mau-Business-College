export default {
  id: 'media-telemetry',
  order: 34,
  codes: {
    'LC-126': ['B', 'Media connection state changes recorded as session events'],
    'LC-127': ['B', 'No raw IPs/ICE candidates stored in reports'],
    'LC-114': ['P', 'Connection quality reported and shown', 'UI untested in a real browser'],
    'LC-434': ['B', 'Connection-quality summaries (measured vs estimated labelled)'],
    'LC-448': ['B', 'Measured facts distinguished from estimates in summaries'],
  },
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/media/state', { need: 'member' }, r => {
      const b = ctx.validate(r.body, {
        state: 'enum:connected|connecting|disconnected|failed|reconnecting',
        peerId: 'str:1..64?',
      });
      ctx.db.t('media_events').insert({
        sessionId: r.session.id,
        userId: r.user.id,
        peerId: b.peerId || null,
        state: b.state,
        ts: Date.now(),
      });
      return { ok: true };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/media/quality', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { rttMs: 'num:0..60000', lossPct: 'num:0..100', kbps: 'num:0..100000' });
      const tier =
        b.lossPct > 10 || b.rttMs > 600 ? 'poor' : b.lossPct > 3 || b.rttMs > 250 ? 'fair' : 'good';
      ctx.db.t('quality').insert({ sessionId: r.session.id, userId: r.user.id, ...b, tier, ts: Date.now() });
      return { tier };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/media/quality-summary', { need: 'staff' }, r => {
      const rows = ctx.db.t('quality').where(q => q.sessionId === r.session.id);
      const by = {};
      for (const q of rows) {
        const a = (by[q.userId] ??= { samples: 0, rtt: 0, loss: 0, poor: 0 });
        a.samples++;
        a.rtt += q.rttMs;
        a.loss += q.lossPct;
        if (q.tier === 'poor') a.poor++;
      }
      const ev = ctx.db.t('media_events').where(e => e.sessionId === r.session.id);
      return {
        kind: 'measured',
        participants: Object.entries(by).map(([u, a]) => ({
          userId: u,
          name: ctx.db.t('users').get(u)?.name,
          samples: a.samples,
          avgRttMs: Math.round(a.rtt / a.samples),
          avgLossPct: +(a.loss / a.samples).toFixed(2),
          poorShare: +(a.poor / a.samples).toFixed(2),
        })),
        mediaFailures: ev.filter(e => e.state === 'failed').length,
        estimates: {
          note: 'Tier thresholds (rtt>250ms/loss>3% fair; rtt>600ms/loss>10% poor) are heuristic estimates, not measured facts',
        },
      };
    });
  },
};
