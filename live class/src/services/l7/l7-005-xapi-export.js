// L7-005: xAPI export. Turns what a class recorded (who attended, who answered each poll, quiz results) into standard xAPI
// statements so any learning record store or LMS can import them. Read only; nothing is sent anywhere by the server.
const V = {
  attended: 'http://adlnet.gov/expapi/verbs/attended',
  answered: 'http://adlnet.gov/expapi/verbs/answered',
  completed: 'http://adlnet.gov/expapi/verbs/completed',
};

export default {
  id: 'l7-xapi-export',
  order: 7305,
  group: 'l7',
  codes: {
    'L7-005': [
      'B',
      'xAPI export: attendance, poll answers and quiz results as standard learning-record statements, downloadable by staff',
    ],
  },
  init(ctx) {
    const actor = (uid, home) => {
      const u = ctx.db.t('users').get(uid) || {};
      return {
        objectType: 'Agent',
        name: u.name || ctx.kit.userName(uid),
        account: { homePage: home, name: u.externalId || uid },
      };
    };
    const build = r => {
      const s = r.session,
        home = (ctx.config?.publicUrl || 'https://measur.example') + '/accounts',
        cls = ctx.kit.cls(s);
      const act = (id, name, type) => ({
        objectType: 'Activity',
        id: `${home.replace('/accounts', '')}/${id}`,
        definition: { name: { en: name }, type },
      });
      const ctxt = {
        contextActivities: {
          parent: [
            act(
              `classes/${cls.id}`,
              cls.name || cls.title || cls.id,
              'http://adlnet.gov/expapi/activities/course',
            ),
          ],
        },
      };
      const out = [];
      for (const a of ctx.db.t('attendance').where(x => x.sessionId === s.id)) {
        const st = ctx.kit.statusOf(a);
        if (!['present', 'late', 'left_early'].includes(st)) continue;
        out.push({
          id: ctx.uid('st'),
          actor: actor(a.userId, home),
          verb: { id: V.attended, display: { en: 'attended' } },
          object: act(
            `sessions/${s.id}`,
            s.title || 'Live class',
            'http://adlnet.gov/expapi/activities/meeting',
          ),
          result: { extensions: { [home + '/status']: st } },
          context: ctxt,
          timestamp: new Date(a.computed?.firstJoin || s.actualStart || s.plannedStart).toISOString(),
        });
      }
      for (const p of ctx.db.t('polls').where(x => x.sessionId === s.id)) {
        for (const q of ctx.db.t('poll_responses').where(x => x.pollId === p.id)) {
          out.push({
            id: ctx.uid('st'),
            actor: actor(q.userId, home),
            verb: { id: V.answered, display: { en: 'answered' } },
            object: act(`polls/${p.id}`, p.title, 'http://adlnet.gov/expapi/activities/question'),
            context: ctxt,
            timestamp: new Date(q.ts || q.createdAt || Date.now()).toISOString(),
          });
        }
      }
      for (const a of ctx.db.t('quiz_attempts').where(x => x.sessionId === s.id && x.submittedAt)) {
        const qz = ctx.db.t('quizzes').get(a.quizId);
        out.push({
          id: ctx.uid('st'),
          actor: actor(a.userId, home),
          verb: { id: V.completed, display: { en: 'completed' } },
          object: act(
            `quizzes/${a.quizId}`,
            qz?.title || 'Quiz',
            'http://adlnet.gov/expapi/activities/assessment',
          ),
          result: {
            completion: true,
            score: {
              raw: a.score,
              max: a.max,
              scaled: a.max ? Math.round((1000 * a.score) / a.max) / 1000 : null,
            },
          },
          context: ctxt,
          timestamp: new Date(a.submittedAt).toISOString(),
        });
      }
      return out;
    };
    ctx.route('GET', '/api/v1/sessions/:sid/l7/xapi', { need: 'staff' }, r => {
      const statements = build(r),
        by = {};
      for (const x of statements) by[x.verb.display.en] = (by[x.verb.display.en] || 0) + 1;
      ctx.log.audit(r, 'l7.xapi.exported', { statements: statements.length });
      return { version: '1.0.3', counts: by, total: statements.length, statements };
    });
  },
};
