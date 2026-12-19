export default {
  id: 'portal-adapter',
  order: 5,
  codes: {
    'LC-533': ['B', 'Local development with simulated portal (seeded users/enrolments/timetable)'],
    'LC-532': [
      'P',
      'Simulated portal exists for integration tests',
      'Integration test suite not written yet',
    ],
    'LC-511': [
      'P',
      'Identity integration contract (authenticate/profile)',
      'Only simulated adapter; HTTP adapter to real portal not built',
    ],
    'LC-514': ['P', 'Enrolment/eligibility adapter contract', 'Simulated only'],
    'LC-515': ['P', 'Trainer-assignment adapter contract', 'Simulated only'],
    'LC-513': ['P', 'Timetable adapter contract', 'Simulated only; no two-way sync'],
  },
  init(ctx) {
    const users = [
      { ext: 'ADM001', name: 'Grace Admin', role: 'admin', pw: 'demo123' },
      { ext: 'AUD001', name: 'Peter Auditor', role: 'auditor', pw: 'demo123' },
      { ext: 'SUP001', name: 'Sara Support', role: 'support', pw: 'demo123' },
      { ext: 'TR001', name: 'Wanjiru Kamau', role: 'trainer', pw: 'demo123' },
      { ext: 'TR002', name: 'Otieno Odhiambo', role: 'trainer', pw: 'demo123' },
      ...Array.from({ length: 30 }, (_, i) => ({
        ext: 'ST' + String(i + 1).padStart(3, '0'),
        name: `Student ${i + 1}`,
        role: 'student',
        pw: 'demo123',
      })),
    ];
    const cohorts = {
      'C2026-ICT': {
        course: 'DICT',
        unit: 'ICT-U1',
        members: users
          .filter(u => u.role === 'student')
          .map(u => u.ext)
          .slice(0, 25),
      },
      'C2026-BUS': {
        course: 'DBM',
        unit: 'BUS-U2',
        members: users
          .filter(u => u.role === 'student')
          .map(u => u.ext)
          .slice(15),
      },
    };
    const adapter = {
      kind: 'simulated',
      authenticate: (ext, pw) => {
        const u = users.find(x => x.ext === ext);
        return u && u.pw === pw ? { externalId: u.ext, name: u.name, role: u.role } : null;
      },
      profile: ext => {
        const u = users.find(x => x.ext === ext);
        return u && { externalId: u.ext, name: u.name, role: u.role, active: true };
      },
      isEnrolled: (ext, cohortId) => !!cohorts[cohortId]?.members.includes(ext),
      cohortsOf: ext =>
        Object.entries(cohorts)
          .filter(([, c]) => c.members.includes(ext))
          .map(([id, c]) => ({ cohortId: id, course: c.course, unit: c.unit })),
      cohortMembers: cohortId => cohorts[cohortId]?.members || [],
      cohortIds: () => Object.keys(cohorts),
      cohort: id => cohorts[id] && { cohortId: id, ...cohorts[id] },
      trainerAssigned: (ext, cohortId) => ext === 'TR001' || (ext === 'TR002' && cohortId === 'C2026-BUS'),
      timetableConfirms: ref => !!ref && String(ref).startsWith('TT-'),
      directory: () => users.map(u => ({ externalId: u.ext, name: u.name, role: u.role })),
    };
    ctx.portal = adapter;
    ctx.route('GET', '/api/v1/portal/adapter', { need: 'any' }, () => ({
      kind: adapter.kind,
      warning: 'Simulated portal for local development only',
    }));
  },
};
