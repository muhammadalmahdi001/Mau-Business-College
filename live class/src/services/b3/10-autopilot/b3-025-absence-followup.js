// B3-025: tells each absent student how to catch up (replay if recorded and still available, materials count) once, shortly after the class ends.
import { autoUi } from '../../../core/kit.js';
const DEF = { delayMin: 30, lookbackHours: 72 };
export default {
  id: 'absence-followup',
  order: 119.4,
  group: 'autopilot',
  codes: { 'B3-025': ['B', 'Absence follow-up: absent students get replay/material catch-up info once'] },
  ui: autoUi('absence-followup', {
    title: 'Absence follow-up',
    summary:
      'For students recorded absent, sends one message with whether a complete recording exists (and until when) and how many materials were shared. Never mentions other students.',
    def: DEF,
    labels: { delayMin: 'Send N min after end', lookbackHours: 'Ignore classes older than (h)' },
    rows: 'recent',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'absent', label: 'Absent students' },
      { key: 'replay', label: 'Replay available', fmt: 'bool' },
    ],
  }),
  init(ctx) {
    const info = s => {
      const cls = ctx.kit.cls(s);
      const rec = ctx.db.t('recordings').find(x => x.sessionId === s.id && x.state === 'complete');
      const mats = ctx.db.t('materials').count(m => m.sessionId === s.id);
      const until =
        rec && cls.policy.replayDays
          ? (s.actualEnd || s.plannedEnd) + cls.policy.replayDays * 86400000
          : null;
      return { cls, replay: !!rec, until, mats };
    };
    ctx.kit.auto('absence-followup', DEF, {
      ranges: { delayMin: '0..1440', lookbackHours: '1..720' },
      title: 'Absence follow-up',
      every: [
        120000,
        c => {
          let sent = 0;
          for (const s of ctx.kit.sessionsWhere(
            x =>
              x.status === 'ended' &&
              x.actualEnd &&
              Date.now() - x.actualEnd >= c.delayMin * 60000 &&
              Date.now() - x.actualEnd <= c.lookbackHours * 3600000,
          )) {
            const { cls, replay, until, mats } = info(s);
            const ids = ctx.kit
              .attendanceOf(s.id)
              .filter(a => ctx.kit.statusOf(a) === 'absent')
              .map(a => a.userId);
            const body =
              `You were marked absent from ${cls.title}. ` +
              (replay
                ? `A recording is available${until ? ' until ' + new Date(until).toLocaleDateString('en-GB') : ''}. `
                : 'No recording is available yet. ') +
              (mats
                ? `${mats} material(s) were shared in class.`
                : 'Ask your trainer for the class materials.');
            sent += ctx.notify(ids, {
              type: 'absence.followup',
              title: 'Catch up on a class you missed',
              body,
              sessionId: s.id,
              dedupeKey: 'abs:' + s.id,
            }).length;
          }
          return { sent };
        },
      ],
      extra: () => ({
        recent: ctx.kit
          .sessionsWhere(x => x.status === 'ended' && x.actualEnd && Date.now() - x.actualEnd < 7 * 86400000)
          .map(s => ({
            title: ctx.kit.cls(s).title,
            absent: ctx.kit.attendanceOf(s.id).filter(a => ctx.kit.statusOf(a) === 'absent').length,
            replay: info(s).replay,
          })),
      }),
    });
  },
};
