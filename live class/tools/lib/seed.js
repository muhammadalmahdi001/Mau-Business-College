// Deterministic history seeding for Batch 3 tests: past ended classes with attendance, quizzes, chat, feedback and media telemetry, written straight into the store (no HTTP) so analytics have data.
const rng = seed => {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
};
export function seedHistory(ctx, { ictClasses = 8, busClasses = 6, seed = 7 } = {}) {
  const R = rng(seed);
  const DAY = 86400000;
  const now = Date.now();
  const ids = { sessions: [], quizzes: [], recordings: [] };
  const trainer = ctx.identity.ensure('TR001'),
    t2 = ctx.identity.ensure('TR002');
  const policy = ctx.classes.sanitizePolicy({});
  const plan = [
    ['C2026-ICT', ictClasses, trainer],
    ['C2026-BUS', busClasses, t2],
  ];
  for (const [cohortId, n, lead] of plan) {
    const members = ctx.portal
      .cohortMembers(cohortId)
      .map(e => ctx.identity.ensure(e))
      .filter(Boolean);
    const co = ctx.portal.cohort(cohortId);
    for (let i = 0; i < n; i++) {
      const start = now - (n - i) * 3 * DAY - 6 * 3600000 + Math.floor(R() * 3600000) * 0;
      const startAt = start - (start % 60000);
      const lateStart = Math.floor(R() * 8) * 60000;
      const cls = ctx.db.t('classes').insert({
        title: `${cohortId === 'C2026-ICT' ? 'ICT' : 'Business'} class ${i + 1}`,
        description: '',
        cohortId,
        courseId: co.course,
        unitId: co.unit,
        outcomes: ['Explain concepts'],
        tz: 'Africa/Nairobi',
        leadId: lead.id,
        coIds: [],
        assessorIds: [],
        roomId: null,
        policy,
        timetableRef: null,
        createdBy: lead.id,
      });
      const s = ctx.db.t('sessions').insert({
        classId: cls.id,
        seq: 1,
        plannedStart: startAt,
        plannedEnd: startAt + 3600000,
        actualStart: startAt + lateStart,
        actualEnd: startAt + lateStart + 3500000,
        status: 'ended',
        substituteLeadId: null,
      });
      ids.sessions.push(s.id);
      const bias = cohortId === 'C2026-ICT' ? 0.82 : 0.7;
      members.forEach((u, k) => {
        const weak = k % 6 === 0;
        const p = weak ? 0.35 : bias;
        const roll = R();
        const status = roll < p ? (R() < 0.2 ? 'late' : 'present') : roll < p + 0.05 ? 'excused' : 'absent';
        const join =
          status === 'absent' || status === 'excused'
            ? null
            : startAt +
              (status === 'late' ? (6 + Math.floor(R() * 12)) * 60000 : Math.floor(R() * 4) * 60000);
        ctx.db.t('attendance').insert({
          sessionId: s.id,
          userId: u.id,
          computed: {
            userId: u.id,
            firstAdmittedAt: join,
            lastDepartedAt: join ? join + 3300000 : null,
            attendedMs: join ? 3300000 : 0,
            technicalGapMs: 0,
            gaps: 0,
            intervals: join ? [[join, join + 3300000]] : [],
            timeline: [],
            multiDevice: 0,
            disconnects: 0,
          },
          technicalStatus: status,
          officialStatus: status,
          state: 'final',
        });
        if (join) {
          for (let c = 0; c < Math.floor(R() * 4); c++)
            ctx.db.t('chat').insert({
              sessionId: s.id,
              userId: u.id,
              name: u.name,
              role: 'student',
              text: [
                'Can you repeat the last point?',
                'I do not understand the network layers',
                'Thanks, clear now',
                'What is the difference between RAM and ROM?',
              ][Math.floor(R() * 4)],
              kind: 'msg',
              to: null,
              pinned: false,
              deleted: false,
              ts: s.actualStart + Math.floor(R() * 3000000),
            });
          if (R() < 0.7)
            ctx.db.t('feedback').insert({
              sessionId: s.id,
              userId: u.id,
              clarity: 2 + Math.floor(R() * 4),
              pace: 2 + Math.floor(R() * 4),
              tech: 3 + Math.floor(R() * 3),
              comment: ['good pace', 'too fast', 'audio was poor', 'examples helped'][Math.floor(R() * 4)],
              ts: s.actualEnd,
            });
          for (let q = 0; q < 3; q++)
            ctx.db.t('quality').insert({
              sessionId: s.id,
              userId: u.id,
              rttMs: weak ? 400 + Math.floor(R() * 500) : 60 + Math.floor(R() * 200),
              lossPct: weak ? 6 + R() * 8 : R() * 2,
              kbps: weak ? 80 + Math.floor(R() * 150) : 500 + Math.floor(R() * 1500),
              tier: weak ? 'poor' : 'good',
              ts: s.actualStart + q * 600000,
            });
        }
      });
      if (i % 2 === 1) {
        const qz = ctx.db.t('quizzes').insert({
          sessionId: s.id,
          title: `Quiz ${i + 1}`,
          kind: 'quiz',
          questions: Array.from({ length: 6 }, (_, j) => ({
            id: 'q' + (j + 1),
            text: `Question ${j + 1}?`,
            type: 'single',
            options: ['a', 'b', 'c', 'd'].map((t, o) => ({ id: 'o' + (o + 1), text: t })),
            correct: ['o' + (1 + (j % 4))],
            points: 1,
          })),
          status: 'closed',
          timeLimitSec: null,
          shuffle: true,
          createdBy: lead.id,
        });
        ids.quizzes.push(qz.id);
        members.forEach((u, k) => {
          if (R() < 0.15) return;
          const ability = 0.35 + 0.6 * R();
          const answers = {};
          let score = 0;
          qz.questions.forEach((q, j) => {
            const hard = j >= 4 ? 0.3 : 0;
            const right = R() < ability - hard;
            const pick = right ? q.correct[0] : 'o' + (1 + Math.floor(R() * 4));
            answers[q.id] = [pick];
            if ([pick].join() === q.correct.join()) score++;
          });
          ctx.db.t('quiz_attempts').insert({
            quizId: qz.id,
            sessionId: s.id,
            userId: u.id,
            startedAt: s.actualStart + 600000,
            deadline: null,
            answers,
            submittedAt: s.actualStart + 600000 + (60 + Math.floor(R() * 400)) * 1000,
            score,
            max: 6,
          });
        });
      }
      ctx.db.t('polls').insert({
        sessionId: s.id,
        title: 'Quick poll',
        type: 'single',
        options: [
          { id: 'a', text: 'Yes' },
          { id: 'b', text: 'No' },
        ],
        correct: null,
        points: 0,
        anonymous: false,
        status: 'closed',
      });
    }
  }
  return ids;
}

// A live ICT class (lead TR001) with active memberships for the trainer and the given students, for tests that need a running session.
export function makeLive(
  ctx,
  students = ['ST001', 'ST002', 'ST003'],
  { cohortId = 'C2026-ICT', lead = 'TR001', minutesAgo = 20 } = {},
) {
  const l = ctx.identity.ensure(lead);
  const co = ctx.portal.cohort(cohortId);
  const now = Date.now();
  const cls = ctx.db.t('classes').insert({
    title: 'Live test class',
    description: '',
    cohortId,
    courseId: co.course,
    unitId: co.unit,
    outcomes: [],
    tz: 'Africa/Nairobi',
    leadId: l.id,
    coIds: [],
    assessorIds: [],
    roomId: null,
    policy: ctx.classes.sanitizePolicy({}),
    timetableRef: null,
    createdBy: l.id,
  });
  const s = ctx.db.t('sessions').insert({
    classId: cls.id,
    seq: 1,
    plannedStart: now - minutesAgo * 60000,
    plannedEnd: now + 40 * 60000,
    actualStart: now - minutesAgo * 60000,
    actualEnd: null,
    status: 'live',
    substituteLeadId: null,
  });
  const mem = (u, role) =>
    ctx.db.t('memberships').insert({
      sessionId: s.id,
      userId: u.id,
      role,
      state: 'active',
      displayName: u.name,
      admittedAt: now - 15 * 60000,
      joinedAt: now - 15 * 60000,
    });
  mem(l, 'lead');
  const sts = students.map(e => ctx.identity.ensure(e));
  sts.forEach(u => mem(u, 'student'));
  return { session: s, cls, lead: l, students: sts };
}
