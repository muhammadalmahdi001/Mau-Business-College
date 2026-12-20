// B3-066: trainer talk time vs student talk time from the browsers' own speaking flags (voice is never analysed or recorded by this feature).
export default {
  id: 'talk-time-ratio',
  order: 141.2,
  group: 'engagement',
  codes: {
    'B3-066': [
      'P',
      'Talk-time ratio: staff vs student speaking seconds from client-reported speaking flags',
      'Depends on browsers reporting speaking state; unreported mics read as silence; untested on real devices',
    ],
  },
  ui: {
    scope: 'session',
    who: ['staff'],
    title: 'Talk-time ratio',
    summary:
      'Sums reported speaking seconds for staff and students and shows the split and how many students spoke.',
    actions: [
      {
        id: 'run',
        label: 'Talk time',
        method: 'GET',
        path: '/api/v1/sessions/:sid/talk-time',
        fields: [],
        auto: true,
        render: {
          type: 'kv',
          keys: ['staffSec', 'studentSec', 'staffPct', 'studentsWhoSpoke', 'studentGini', 'note'],
          fmt: { staffPct: 'pct' },
        },
      },
    ],
  },
  init(ctx) {
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/sessions/:sid/talk-time', { need: 'staff' }, r => {
      let staff = 0,
        stu = 0;
      const per = [];
      for (const m of ctx.kit.membersOf(r.session.id)) {
        const sec = ctx.b3.activity?.of(r.session.id, m.userId).speakSec || 0;
        if (['lead', 'co', 'assessor'].includes(m.role) || ctx.kit.staffIdsOf(r.session).includes(m.userId))
          staff += sec;
        else if (m.role === 'student') {
          stu += sec;
          per.push(sec);
        }
      }
      return {
        staffSec: staff,
        studentSec: stu,
        staffPct: stats.pct(staff, staff + stu),
        studentsWhoSpoke: per.filter(x => x > 0).length,
        studentGini: stats.round(stats.gini(per), 2),
        note:
          staff + stu === 0
            ? 'No speaking was reported for this class.'
            : 'Client-reported speaking flags; not voice analysis.',
      };
    });
  },
};
