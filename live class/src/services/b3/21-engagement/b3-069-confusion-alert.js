// B3-069: alerts the trainer in real time when the share of students signalling "confused"/"slower" in a short window crosses a threshold.
import { autoUi } from '../../../core/kit.js';
const DEF = { windowSec: 120, sharePct: 25, minCount: 3 };
export default {
  id: 'confusion-alert',
  order: 142.2,
  group: 'engagement',
  codes: {
    'B3-069': [
      'B',
      'Confusion alert: share of confused/slower signals in a window above threshold → live staff alert',
    ],
  },
  ui: autoUi('confusion-alert', {
    title: 'Confusion alert',
    summary:
      'Counts distinct students whose latest "confused" or "slower" signal falls inside the window; alerts staff when it is at least N students and X% of the students in the room (once per 10 minutes).',
    def: DEF,
    labels: { windowSec: 'Window (s)', sharePct: 'Share of room %', minCount: 'Minimum students' },
    rows: 'live',
    cols: [
      { key: 'title', label: 'Live class' },
      { key: 'confused', label: 'Confused/slower' },
      { key: 'students', label: 'Students in room' },
      { key: 'sharePct', label: 'Share', fmt: 'pct' },
    ],
  }),
  init(ctx) {
    const measure = (s, c) => {
      const sig = ctx.b3.activity?.state(s.id).signals || [];
      const last = new Map();
      for (const x of sig) if (Date.now() - x.ts <= c.windowSec * 1000) last.set(x.userId, x.signal);
      const confused = [...last.values()].filter(x => ['confused', 'slower'].includes(x)).length;
      const students = ctx.kit.membersOf(
        s.id,
        m => m.role === 'student' && ctx.seats.HOLD.includes(m.state),
      ).length;
      return { confused, students, sharePct: ctx.kit.stats.pct(confused, students) };
    };
    ctx.kit.auto('confusion-alert', DEF, {
      ranges: { windowSec: '30..900', sharePct: '1..100', minCount: '1..21' },
      title: 'Confusion alert',
      every: [
        15000,
        c => {
          let n = 0;
          for (const s of ctx.kit.sessionsWhere(x => x.status === 'live')) {
            const m = measure(s, c);
            if (m.confused >= c.minCount && m.sharePct >= c.sharePct) {
              const bucket = Math.floor(Date.now() / 600000);
              const al = ctx.kit.alert({
                kind: 'class.confusion',
                key: `conf:${s.id}:${bucket}`,
                severity: 'warn',
                sessionId: s.id,
                notify: false,
                ttlMs: 600000,
                text: `${m.confused} of ${m.students} students (${m.sharePct}%) signalled confusion in the last ${c.windowSec}s. Consider pausing to recap.`,
              });
              if (!al.duplicate) n++;
            }
          }
          return { alerts: n };
        },
      ],
      extra: (r, c) => ({
        live: ctx.kit
          .sessionsWhere(x => x.status === 'live' && ctx.kit.mineOrAdmin(r, x))
          .map(s => ({ title: ctx.kit.cls(s).title, ...measure(s, c) })),
      }),
    });
  },
};
