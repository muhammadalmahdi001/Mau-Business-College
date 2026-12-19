// B3-023: a student who first joins a class that is already live starts muted (so a late arrival never interrupts); reconnects are not re-muted.
import { autoUi } from '../../../core/kit.js';
const DEF = { enabled: true, graceSec: 120 };
export default {
  id: 'late-joiner-auto-mute',
  order: 119.2,
  group: 'autopilot',
  codes: {
    'B3-023': [
      'B',
      'Late-joiner auto-mute: first-time joiners after live start +grace start muted, reconnects untouched',
    ],
  },
  ui: autoUi('late-joiner-auto-mute', {
    title: 'Late-joiner auto-mute',
    summary:
      'Reacts to admissions: if a student is admitted for the first time more than N seconds after the class went live, their microphone permission is set to off (trainer can re-enable).',
    def: DEF,
    labels: { enabled: 'Enabled', graceSec: 'Grace after live start (s)' },
    rows: 'recent',
    cols: [
      { key: 'at', label: 'When', fmt: 'time' },
      { key: 'name', label: 'Student' },
      { key: 'lateSec', label: 'Seconds after start' },
    ],
  }),
  init(ctx) {
    const T = () => ctx.db.t('b3_latemutes');
    const { cfg } = ctx.kit.auto('late-joiner-auto-mute', DEF, {
      ranges: { graceSec: '0..3600' },
      extra: () => ({
        recent: T()
          .all()
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, 40)
          .map(x => ({ at: x.createdAt, name: x.name, lateSec: x.lateSec })),
      }),
    });
    ctx.bus.on('membership', m => {
      const c = cfg();
      if (!c.enabled || m.state !== 'active' || m.role !== 'student') return;
      const s = ctx.db.t('sessions').get(m.sessionId);
      if (!s || s.status !== 'live' || !s.actualStart) return;
      const late = Date.now() - s.actualStart;
      if (late < c.graceSec * 1000) return;
      if (
        ctx.db
          .t('mevents')
          .count(e => e.sessionId === s.id && e.userId === m.userId && e.type === 'admitted') !== 1
      )
        return;
      if (T().find(x => x.sessionId === s.id && x.userId === m.userId)) return;
      const ms = ctx.media.state(s.id);
      ms.perms[m.userId] = { ...ms.perms[m.userId], mic: false };
      ctx.save();
      ctx.rt.publish(s.id, 'media.permissions', { userId: m.userId, ...ms.perms[m.userId] });
      ctx.rt.publish(s.id, 'media.forceMute', { userId: m.userId });
      T().insert({
        sessionId: s.id,
        userId: m.userId,
        name: m.displayName,
        lateSec: Math.round(late / 1000),
      });
      ctx.kit.audit(
        'media.auto_mute_late_joiner',
        { lateSec: Math.round(late / 1000) },
        { sessionId: s.id, targetId: m.userId },
      );
    });
  },
};
