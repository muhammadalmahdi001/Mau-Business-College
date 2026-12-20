// B3-070: turns the faster/slower/agree/break signals of the last minutes into one plain recommendation for the trainer.
export default {
  id: 'pace-advisor',
  order: 142.3,
  group: 'engagement',
  codes: { 'B3-070': ['B', 'Pace advisor: signal balance (faster/slower/break/confused) → plain advice'] },
  ui: {
    scope: 'session',
    who: ['staff'],
    title: 'Pace advisor',
    summary:
      'Net pace = faster − (slower + confused/2) over the last 5 minutes, relative to students in the room. Rule thresholds: ±15% of the room.',
    actions: [
      {
        id: 'run',
        label: 'Advice now',
        method: 'GET',
        path: '/api/v1/sessions/:sid/pace',
        fields: [],
        auto: true,
        render: { type: 'kv', keys: ['advice', 'faster', 'slower', 'confused', 'breakVotes', 'students'] },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/pace', { need: 'staff' }, r => {
      const sig = ctx.b3.activity?.state(r.session.id).signals || [];
      const last = new Map();
      for (const x of sig) if (Date.now() - x.ts <= 300000) last.set(x.userId, x.signal);
      const n = k => [...last.values()].filter(x => x === k).length;
      const students = Math.max(
        1,
        ctx.kit.membersOf(r.session.id, m => m.role === 'student' && ctx.seats.HOLD.includes(m.state)).length,
      );
      const faster = n('faster'),
        slower = n('slower'),
        confused = n('confused'),
        brk = n('break');
      const net = (faster - slower - confused / 2) / students;
      const advice =
        brk / students >= 0.25
          ? 'Several students ask for a break.'
          : net <= -0.15
            ? 'Slow down or recap: more students are lost than keeping up.'
            : net >= 0.15
              ? 'You can speed up or add a harder example.'
              : 'Pace looks right.';
      return { advice, faster, slower, confused, breakVotes: brk, students };
    });
  },
};
