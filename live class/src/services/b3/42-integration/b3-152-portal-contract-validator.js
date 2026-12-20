// B3-152: validates what the portal sends (people, cohorts, assignments, timetable) against the contract's invariants before it is accepted into the snapshot, listing exact problems (duplicate ids, unknown roles, members missing from the directory, bad timetable times).
const ROLES = new Set(['admin', 'trainer', 'student', 'auditor', 'support']);
export const validate = j => {
  const problems = [];
  const add = m => problems.length < 50 && problems.push(m);
  if (!j || typeof j !== 'object') return { ok: false, problems: ['payload is not an object'] };
  const users = Array.isArray(j.users) ? j.users : (add('users must be an array'), []);
  const ids = new Set();
  users.forEach((u, i) => {
    if (!u || typeof u.externalId !== 'string' || !u.externalId)
      return add(`users[${i}]: externalId missing`);
    if (ids.has(u.externalId)) add(`users[${i}]: duplicate externalId ${u.externalId}`);
    ids.add(u.externalId);
    if (!ROLES.has(u.role)) add(`users[${i}] ${u.externalId}: unknown role ${u.role}`);
    if (typeof u.name !== 'string' || !u.name.trim()) add(`users[${i}] ${u.externalId}: name missing`);
  });
  const cohorts =
    j.cohorts && typeof j.cohorts === 'object' && !Array.isArray(j.cohorts)
      ? j.cohorts
      : (add('cohorts must be an object keyed by cohort id'), {});
  for (const [id, c] of Object.entries(cohorts)) {
    if (!Array.isArray(c?.members)) {
      add(`cohort ${id}: members must be an array`);
      continue;
    }
    for (const m of c.members) {
      if (!ids.has(m)) add(`cohort ${id}: member ${m} not in users`);
      else if (users.find(u => u.externalId === m)?.role !== 'student')
        add(`cohort ${id}: member ${m} is not a student`);
    }
    if (new Set(c.members).size !== c.members.length) add(`cohort ${id}: duplicate members`);
    if (c.members.length > 500) add(`cohort ${id}: implausibly large (${c.members.length})`);
  }
  for (const [i, a] of (j.trainerAssignments || []).entries()) {
    if (!ids.has(a?.externalId)) add(`trainerAssignments[${i}]: unknown person ${a?.externalId}`);
    if (!cohorts[a?.cohortId]) add(`trainerAssignments[${i}]: unknown cohort ${a?.cohortId}`);
  }
  const refs = new Set();
  for (const [i, t] of (j.timetable || []).entries()) {
    if (!t?.ref) add(`timetable[${i}]: ref missing`);
    else if (refs.has(t.ref)) add(`timetable[${i}]: duplicate ref ${t.ref}`);
    refs.add(t?.ref);
    if (!cohorts[t?.cohortId]) add(`timetable[${i}] ${t?.ref}: unknown cohort ${t?.cohortId}`);
    if (!(t?.endAt > t?.startAt)) add(`timetable[${i}] ${t?.ref}: endAt must be after startAt`);
    if (!ids.has(t?.leadExternalId)) add(`timetable[${i}] ${t?.ref}: unknown lead ${t?.leadExternalId}`);
  }
  return {
    ok: problems.length === 0,
    problems,
    counts: {
      users: users.length,
      cohorts: Object.keys(cohorts).length,
      timetable: (j.timetable || []).length,
    },
  };
};
export default {
  id: 'portal-contract-validator',
  order: 210.1,
  group: 'integration',
  codes: {
    'B3-152': [
      'B',
      'Portal contract validator: invariant checks on portal data with exact problem list; gate for sync',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Portal contract check',
    summary:
      'Paste a portal /sync payload (or use the last one fetched) to see exactly what would be rejected. The sync refuses a payload with any problem, so a bad portal export cannot silently remove people or cohorts.',
    actions: [
      {
        id: 'check',
        label: 'Validate payload',
        method: 'POST',
        path: '/api/v1/b3/portal/validate',
        fields: [{ name: 'payload', label: 'Payload JSON', type: 'json' }],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    ctx.b3.portalContract = { validate };
    ctx.route('POST', '/api/v1/b3/portal/validate', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.body, { payload: 'obj' });
      const v = validate(b.payload);
      return {
        ok: v.ok,
        problemCount: v.problems.length,
        problems: v.problems.join(' | ') || 'none',
        counts: JSON.stringify(v.counts),
      };
    });
  },
};
