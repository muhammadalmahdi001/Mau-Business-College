// B3-001: role-aware catalog of every batch-3 feature action, so the frontend console and the in-class "Smart" tab can render forms and results for them.
const GROUPS = {
  core: 'Console & automation',
  autopilot: 'Autopilot (runs by itself)',
  scheduling: 'Scheduling intelligence',
  attendance: 'Attendance analytics',
  engagement: 'Engagement & teaching',
  assessment: 'Assessment analytics',
  integrity: 'Integrity & privacy',
  reports: 'Reports & exports',
  comms: 'Communication',
  media: 'Media & connectivity',
  platform: 'Platform & operations',
  integration: 'Portal integration',
  access: 'Accessibility & language',
  learners: 'Learner analytics',
  live: 'In-class tools (live)',
  autopilot2: 'Autopilot II (runs by itself)',
  support: 'Learner support',
  governance: 'Governance & privacy',
  capacity: 'Capacity & planning',
  quality: 'Data quality & integrity',
  comms2: 'Communication logic',
  platform2: 'Platform health II',
  integration2: 'Portal integration II',
  assessment2: 'Assessment tools II',
  reports2: 'Reports & evidence II',
  access2: 'Accessibility QC',
  learners2: 'Learner analytics II',
  live2: 'In-class tools II (live)',
  autopilot3: 'Autopilot III (runs by itself)',
  trainer: 'Trainer assistant',
  student: 'Student assistant',
  quality2: 'Data quality II',
  governance2: 'Governance II',
  comms3: 'Communication III',
  platform3: 'Platform health III',
  integration3: 'Portal integration III',
  assessment3: 'Assessment tools III',
  reports3: 'Reports & evidence III',
  ledger6: 'Evidence & ledger hardening',
  storage6: 'Storage, retention & derivatives',
  roles6: 'Roles, admission & service identities',
  media6: 'Media enforcement & provider',
  security6: 'Security controls',
  privacy6: 'Privacy & data-subject workflows',
  admin6: 'Administration & configuration',
  portal6: 'Portal integration IV',
  resilience6: 'Resilience & failure policy',
  observe6: 'Observability',
  docs6: 'Generated specifications & documents',
  data6: 'Relational migration',
  learn6: 'Classroom & student features',
  sched6: 'Scheduling logic',
  ops7: 'Operations & automation VII',
  drill7: 'Verification drills',
  portal7: 'Portal integration V',
  learn7: 'Assessment & learning VII',
  student7: 'Student autopilot',
  trainer7: 'Trainer autopilot & planning',
  live7: 'In-class tools VII (live)',
  reports7: 'Reports & evidence IV',
  comms7: 'Communication IV',
  sec7: 'Security VII',
  record7: 'Recording & replay VII',
  docs7: 'Developer & integration docs',
  platform7: 'Platform delivery',
  analytics7: 'Analytics VII',
  engage7: 'Teaching & engagement VII',
  sched8: 'Timetable rules & planning VIII',
  attend8: 'Attendance & learner support VIII',
  assess8: 'Assessment & competency VIII',
  live8: 'In-class automation VIII (live)',
  comms8: 'Notifications & student autopilot VIII',
  report8: 'Reports, records & evidence VIII',
  secure8: 'Security, privacy & integrity VIII',
  ops8: 'Operations, repair & portal VIII',
  browser8: 'Browser features VIII',
};
export default {
  id: 'ui-catalog',
  order: 101,
  group: 'core',
  codes: {
    'B3-001': [
      'B',
      'Role-aware feature catalog + lookup lists that drive the console and in-class Smart tab',
    ],
  },
  ui: {
    scope: 'global',
    who: ['any'],
    title: 'Feature catalog',
    summary:
      'Everything in the Smart tools console comes from this catalog; counts below are what your role can see.',
    actions: [
      {
        id: 'mine',
        label: 'What can I use?',
        method: 'GET',
        path: '/api/v1/b3/catalog/summary',
        fields: [],
        render: {
          type: 'table',
          rows: 'groups',
          cols: [
            { key: 'label', label: 'Group' },
            { key: 'features', label: 'Features' },
            { key: 'actions', label: 'Actions' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const roleOK = (who, user, rel) =>
      !who ||
      who.includes('any') ||
      who.includes(user.role) ||
      (rel &&
        (who.includes(rel) ||
          (who.includes('staff') && ['lead', 'co', 'admin'].includes(rel)) ||
          (who.includes('teaching') && ['lead', 'co', 'assessor', 'admin'].includes(rel)) ||
          who.includes('member')));
    const build = (user, sid) => {
      let rel = null;
      if (sid) rel = ctx.kit.relationOf(user, sid);
      const out = [];
      for (const m of ctx.services) {
        if (!m.ui) continue;
        const u = m.ui;
        const sess = u.scope === 'session';
        if (sess && !sid) continue;
        if (!sess && sid && !u.alsoInSession) continue;
        if (sess && !rel) continue;
        if (!roleOK(u.who, user, sess ? rel : null)) continue;
        const acts = (u.actions || []).filter(a => !a.who || roleOK(a.who, user, sess ? rel : null));
        if (!acts.length && !u.live && !u.liveGlobal) continue;
        out.push({
          code: Object.keys(m.codes)[0],
          id: m.id,
          group: m.group || 'core',
          groupLabel: GROUPS[m.group] || m.group,
          title: u.title,
          summary: u.summary || '',
          note: Object.values(m.codes)[0][2] || null,
          status: { B: 'built', P: 'partial', K: 'black' }[Object.values(m.codes)[0][0]] || 'partial',
          scope: u.scope,
          automatic: !!u.automatic,
          live: u.live || null,
          liveGlobal: u.liveGlobal || null,
          actions: acts,
        });
      }
      return out;
    };
    ctx.route('GET', '/api/v1/b3/catalog', { need: 'any' }, r => {
      const sid = r.query.sid || null;
      if (sid && !ctx.db.t('sessions').get(sid)) throw new ctx.HttpError(404, 'session_not_found');
      return { groups: GROUPS, features: build(r.user, sid), sid };
    });
    ctx.route('GET', '/api/v1/b3/catalog/summary', { need: 'any' }, r => {
      const f = build(r.user, null);
      const g = {};
      for (const x of f) {
        g[x.group] ??= { group: x.group, label: x.groupLabel, features: 0, actions: 0 };
        g[x.group].features++;
        g[x.group].actions += x.actions.length;
      }
      return { groups: Object.values(g), total: f.length };
    });
    ctx.route('GET', '/api/v1/b3/lookup/:kind', { need: 'any' }, r => {
      const k = r.params.kind;
      const u = r.user;
      const T = n => ctx.db.t(n);
      if (k === 'sessions')
        return {
          items: ctx.views
            .forUser(u)
            .filter(s => !['cancelled'].includes(s.status))
            .map(s => ({
              value: s.id,
              label: `${s.title} — ${new Date(s.plannedStart).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi' })} (${s.status})`,
            })),
        };
      if (k === 'classes') {
        const cl = T('classes').where(
          c =>
            u.role === 'admin' || c.leadId === u.id || c.coIds.includes(u.id) || c.assessorIds.includes(u.id),
        );
        return { items: cl.map(c => ({ value: c.id, label: `${c.title} (${c.cohortId})` })) };
      }
      if (k === 'cohorts') {
        const set = new Set(
          T('classes')
            .all()
            .map(c => c.cohortId),
        );
        for (const c of ['C2026-ICT', 'C2026-BUS']) if (ctx.portal.cohort(c)) set.add(c);
        return { items: [...set].map(c => ({ value: c, label: c })) };
      }
      if (k === 'students') {
        if (!['admin', 'trainer', 'support'].includes(u.role)) throw new ctx.HttpError(403, 'forbidden');
        return {
          items: T('users')
            .where(x => x.role === 'student' && x.active)
            .map(x => ({ value: x.id, label: `${x.name} (${x.externalId})` })),
        };
      }
      if (k === 'trainers') {
        if (!['admin', 'trainer'].includes(u.role)) throw new ctx.HttpError(403, 'forbidden');
        return {
          items: T('users')
            .where(x => x.role === 'trainer' && x.active)
            .map(x => ({ value: x.id, label: `${x.name} (${x.externalId})` })),
        };
      }
      if (k === 'recordings') {
        const vis = new Set(ctx.views.forUser(u).map(s => s.id));
        return {
          items: T('recordings')
            .where(x => vis.has(x.sessionId))
            .map(x => ({ value: x.id, label: `${x.id} (${x.state})` })),
        };
      }
      throw new ctx.HttpError(404, 'unknown_lookup');
    });
  },
};
