// B3-012: weighted readiness checklist for upcoming classes; warns the lead when the score is below threshold shortly before start.
const DEF = { windowMin: 30, threshold: 70 };
export default {
  id: 'pre-class-readiness',
  order: 111,
  group: 'autopilot',
  codes: {
    'B3-012': [
      'B',
      'Pre-class readiness score (lead, agenda, outcomes, materials, assessment, recording policy, conflicts) with automatic warning',
    ],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    automatic: true,
    title: 'Pre-class readiness',
    summary:
      'Scores each upcoming class 0–100 from 8 weighted checks and warns the lead before start if it is under the threshold. Rule-based, not predictive.',
    actions: [
      {
        id: 'status',
        label: 'Upcoming classes and scores',
        method: 'GET',
        path: '/api/v1/b3/auto/pre-class-readiness/status',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'sessions',
          cols: [
            { key: 'title', label: 'Class' },
            { key: 'plannedStart', label: 'Starts', fmt: 'time' },
            { key: 'score', label: 'Score' },
            { key: 'missing', label: 'Missing', fmt: 'json' },
          ],
        },
      },
      {
        id: 'one',
        label: 'Checklist for one class',
        method: 'GET',
        path: '/api/v1/b3/auto/readiness/:sessionId',
        fields: [{ name: 'sessionId', label: 'Class session', ref: 'sessions' }],
        render: {
          type: 'table',
          rows: 'checks',
          cols: [
            { key: 'label', label: 'Check' },
            { key: 'weight', label: 'Weight' },
            { key: 'pass', label: 'OK', fmt: 'bool' },
            { key: 'detail', label: 'Detail' },
          ],
        },
      },
      {
        id: 'cfg',
        label: 'Set thresholds',
        who: ['admin'],
        method: 'PUT',
        path: '/api/v1/b3/auto/pre-class-readiness/config',
        fields: [
          {
            name: 'windowMin',
            label: 'Warn this many minutes before start',
            type: 'number',
            default: 30,
            optional: true,
          },
          { name: 'threshold', label: 'Minimum score', type: 'number', default: 70, optional: true },
        ],
        render: { type: 'kv', path: 'config' },
      },
    ],
  },
  init(ctx) {
    const kv = ctx.db.t('kv'),
      KEY = 'b3cfg:pre-class-readiness';
    const cfg = () => ({ ...DEF, ...(kv.get(KEY)?.v || {}) });
    const check = s => {
      const cls = ctx.kit.cls(s),
        p = cls.policy,
        T = n => ctx.db.t(n);
      const lead = ctx.kit.user(ctx.kit.leadIdOf(s));
      const ag = T('sstate').get(s.id + ':agenda')?.v;
      const conf = ctx.conflicts
        .find({
          leadId: ctx.kit.leadIdOf(s),
          coIds: cls.coIds,
          cohortId: cls.cohortId,
          roomId: cls.roomId,
          start: s.plannedStart,
          end: s.plannedEnd,
          exclude: s.id,
        })
        .filter(c => c.kind !== 'holiday');
      const mats = T('materials').count(m => m.sessionId === s.id && m.status === 'published');
      const assess =
        T('polls').count(x => x.sessionId === s.id) + T('quizzes').count(x => x.sessionId === s.id);
      const rows = [
        [
          'lead_active',
          'Lead trainer account active',
          15,
          !!lead?.active,
          lead?.active ? lead.name : 'no active lead',
        ],
        [
          'lead_assigned',
          'Lead assigned to cohort in portal',
          10,
          !!lead && ctx.portal.trainerAssigned(lead.externalId, cls.cohortId),
          cls.cohortId,
        ],
        ['agenda', 'Agenda prepared', 15, (ag?.items?.length || 0) > 0, (ag?.items?.length || 0) + ' items'],
        [
          'outcomes',
          'Learning outcomes listed',
          15,
          (cls.outcomes || []).length > 0,
          (cls.outcomes || []).length + ' outcomes',
        ],
        ['materials', 'Materials published', 10, mats > 0, mats + ' published'],
        ['assessment', 'Poll or quiz prepared', 10, assess > 0, assess + ' prepared'],
        [
          'recording',
          'Recording policy workable',
          10,
          !(p.recording === 'required' && ctx.sysconf.recordingEnabled === false) &&
            ['off', 'optional', 'required'].includes(p.recording),
          p.recording,
        ],
        [
          'conflicts',
          'No clashes (trainer, cohort, room)',
          15,
          conf.length === 0,
          conf.length ? conf.map(c => c.kind).join(', ') : 'none',
        ],
      ];
      const checks = rows.map(([id, label, weight, pass, detail]) => ({ id, label, weight, pass, detail }));
      return {
        checks,
        score: checks.reduce((a, c) => a + (c.pass ? c.weight : 0), 0),
        missing: checks.filter(c => !c.pass).map(c => c.id),
      };
    };
    const upcoming = () =>
      ctx.kit.sessionsWhere(s => ['scheduled', 'open'].includes(s.status) && s.plannedEnd > Date.now());
    ctx.route(
      'GET',
      '/api/v1/b3/auto/readiness/:sessionId',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const s = ctx.kit.session(r.params.sessionId);
        ctx.kit.need(r.user.role === 'admin' || ctx.kit.staffIdsOf(s).includes(r.user.id), 403, 'staff_only');
        return { session: ctx.kit.sessionBrief(s), ...check(s) };
      },
    );
    ctx.route(
      'GET',
      '/api/v1/b3/auto/pre-class-readiness/status',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => ({
        config: cfg(),
        sessions: upcoming()
          .filter(s => r.user.role === 'admin' || ctx.kit.staffIdsOf(s).includes(r.user.id))
          .sort((a, b) => a.plannedStart - b.plannedStart)
          .slice(0, 50)
          .map(s => ({ ...ctx.kit.sessionBrief(s), ...check(s) })),
      }),
    );
    ctx.route('PUT', '/api/v1/b3/auto/pre-class-readiness/config', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { windowMin: 'int:5..720?', threshold: 'int:1..100?' });
      const cur = cfg(),
        v = { ...cur, ...b };
      kv.get(KEY) ? kv.update(KEY, { v }) : kv.insert({ id: KEY, v });
      ctx.log.audit(r, 'b3.config.changed', { id: 'pre-class-readiness', before: cur, after: v });
      return { config: v };
    });
    ctx.kit.every(
      'pre-class-readiness',
      60000,
      () => {
        const c = cfg(),
          now = Date.now();
        let warned = 0,
          scanned = 0;
        for (const s of upcoming()) {
          const lead = s.plannedStart - now;
          if (lead < 0 || lead > c.windowMin * 60000) continue;
          scanned++;
          const res = check(s);
          if (res.score >= c.threshold) continue;
          const al = ctx.kit.alert({
            kind: 'class.not_ready',
            key: `ready:${s.id}:${s.plannedStart}`,
            severity: 'warn',
            sessionId: s.id,
            ttlMs: 24 * 3600000,
            text: `${ctx.kit.cls(s).title} starts in ${Math.round(lead / 60000)} min and is ${res.score}/100 ready. Missing: ${res.checks
              .filter(x => !x.pass)
              .map(x => x.label)
              .join('; ')}`,
            data: { score: res.score },
          });
          if (!al.duplicate) warned++;
        }
        return { scanned, warned };
      },
      { title: 'Pre-class readiness warnings' },
    );
  },
};
