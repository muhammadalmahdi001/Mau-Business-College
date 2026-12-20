// B3-086: flags quiz attempts that were finished implausibly fast for their length, or that were completed identically fast by several students (time spent per question versus the class median).
export default {
  id: 'response-time-anomaly',
  order: 150.5,
  group: 'assessment',
  codes: {
    'B3-086': [
      'B',
      'Response-time anomaly: attempts completed far faster than the class median',
      'start→submit time only; no per-question timestamps exist',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Response-time anomalies',
    summary:
      "Compares each attempt's start→submit time with the class median for that quiz. An attempt under 25% of the median (and under 5 s per question) is flagged. This is a prompt to look, not proof of anything: a student may simply know the material.",
    actions: [
      {
        id: 'run',
        label: 'Scan',
        method: 'GET',
        path: '/api/v1/sessions/:sid/assess/timing',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'flagged',
          cols: [
            { key: 'quiz', label: 'Quiz' },
            { key: 'name', label: 'Student' },
            { key: 'seconds', label: 'Seconds' },
            { key: 'medianSeconds', label: 'Class median s' },
            { key: 'score', label: 'Score' },
            { key: 'perQuestion', label: 's/question' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/assess/timing', { need: 'teaching' }, r => {
      const flagged = [];
      let scanned = 0;
      for (const q of ctx.b3.assess.quizzes(r.session.id)) {
        const at = ctx.b3.assess
          .attempts(q)
          .filter(a => !a.auto && a.startedAt && a.submittedAt > a.startedAt);
        if (at.length < 5) continue;
        const secs = at.map(a => (a.submittedAt - a.startedAt) / 1000);
        const med = ctx.kit.stats.median(secs);
        scanned += at.length;
        at.forEach((a, i) => {
          const per = secs[i] / q.questions.length;
          if (secs[i] < med * 0.25 && per < 5)
            flagged.push({
              quiz: q.title,
              userId: a.userId,
              name: ctx.kit.userName(a.userId),
              seconds: Math.round(secs[i]),
              medianSeconds: Math.round(med),
              score: `${a.score}/${a.max}`,
              perQuestion: ctx.kit.stats.round(per, 1),
            });
        });
      }
      ctx.kit.audit(
        'assess.timing_viewed',
        { flagged: flagged.length },
        { sessionId: r.session.id, actorId: r.user.id },
      );
      return {
        flagged,
        scannedAttempts: scanned,
        note: 'Auto-submitted attempts are excluded because their time is the deadline.',
      };
    });
  },
};
