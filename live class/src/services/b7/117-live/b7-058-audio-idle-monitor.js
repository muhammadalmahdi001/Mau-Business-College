// B7-058: browsers report their microphone level every few seconds; staff see who is unmuted but silent for long, and who is unmuted with constant background noise.
import { svc, get, tbl, F, round } from '../../../lib/b7.js';
export default svc({
  id: 'audio-idle-monitor',
  code: 'B7-058',
  group: 'live7',
  order: 890,
  scope: 'session',
  who: ['staff'],
  st: 'B',
  live: 'live/b7-058-audio-level.js',
  name: 'Unmuted-but-idle and noisy microphone monitor, fed by level reports from each browser',
  summary:
    'Each student’s browser measures only a loudness number (0–1, never audio) every 5 seconds while unmuted and posts it. Staff see students unmuted and silent for the idle time (default 5 min) and students whose level stayed above the noise line for the noise time (default 60 s) so they can ask them to mute. Levels live in memory for the class only.',
  actions: [
    get(
      'Idle or noisy microphones',
      '/api/v1/sessions/:sid/b7/audio-idle',
      tbl('rows', 'name|Student', 'issue|Issue', 'minutes|Minutes'),
      {
        auto: true,
        who: ['staff'],
        fields: [F.num('idleMin', 'Idle after (minutes)', 5), F.num('noiseSec', 'Noisy for (seconds)', 60)],
      },
    ),
  ],
  init(ctx) {
    const S = new Map();
    const sess = sid => S.get(sid) || S.set(sid, new Map()).get(sid);
    ctx.b7 = ctx.b7 || {};
    ctx.b7.audio = { sess, SPEAK: 0.08, NOISE: 0.25 };
    ctx.bus.on('session.state', ({ session, to }) => {
      if (['ended', 'cancelled', 'archived'].includes(to)) S.delete(session.id);
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b7/audio-level', { need: 'member', status: 202 }, r => {
      const b = ctx.validate(r.body, { level: 'num:0..1', muted: 'bool' });
      const m = sess(r.session.id);
      const now = Date.now();
      const e = m.get(r.user.id) || { unmutedSince: null, lastSpoke: null, noisySince: null, level: 0 };
      if (b.muted) {
        e.unmutedSince = null;
        e.noisySince = null;
        e.lastSpoke = null;
      } else {
        e.unmutedSince = e.unmutedSince || now;
        if (b.level >= ctx.b7.audio.SPEAK) e.lastSpoke = now;
        if (b.level >= ctx.b7.audio.NOISE) e.noisySince = e.noisySince || now;
        else e.noisySince = null;
      }
      e.level = b.level;
      e.ts = now;
      m.set(r.user.id, e);
      ctx.bus.emit('b7.audio', { sid: r.session.id, userId: r.user.id, level: b.level, muted: b.muted, now });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b7/audio-idle', { need: 'staff' }, r => {
      const idle = Math.max(1, Math.min(120, +r.query.idleMin || 5)) * 60000,
        noise = Math.max(10, Math.min(900, +r.query.noiseSec || 60)) * 1000;
      const now = Date.now();
      const rows = [];
      for (const [uid, e] of sess(r.session.id)) {
        if (ctx.db.t('users').get(uid)?.role !== 'student' || !e.unmutedSince || now - e.ts > 30000) continue;
        if (e.noisySince && now - e.noisySince >= noise)
          rows.push({
            userId: uid,
            name: ctx.kit.userName(uid),
            issue: 'noisy (constant loud background)',
            minutes: round((now - e.noisySince) / 60000, 1),
          });
        else if (now - (e.lastSpoke || e.unmutedSince) >= idle)
          rows.push({
            userId: uid,
            name: ctx.kit.userName(uid),
            issue: 'unmuted and silent',
            minutes: round((now - (e.lastSpoke || e.unmutedSince)) / 60000, 1),
          });
      }
      return { rows: rows.sort((a, b) => b.minutes - a.minutes) };
    });
  },
});
