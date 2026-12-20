// B4-063: finds conflicts of interest in class staffing (staff enrolled in their own cohort, lead also assessor, same person twice).
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'role-conflict-detector',
  code: 'B4-063',
  group: 'governance',
  order: 293,
  who: ['admin', 'auditor'],
  name: 'Role-conflict detector: staff enrolled in their own cohort, lead = assessor, duplicate staff roles',
  summary:
    'Checks every class: a staff member who is also on the cohort roster, the lead listed as assessor or co-trainer, the same person listed twice among co-trainers/assessors. Each finding names the rule so it can be fixed in staffing. Read-only.',
  actions: [
    get(
      'Scan staffing',
      '/api/v1/b4/governance/role-conflicts',
      tbl('findings', 'klass|Class', 'cohortId|Cohort', 'person|Person', 'rule|Rule'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b4/governance/role-conflicts',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const f = [];
        for (const c of ctx.db.t('classes').all()) {
          const roster = new Set(ctx.kit.cohortUserIds(c.cohortId));
          const add = (id, rule) =>
            f.push({ klass: c.title, cohortId: c.cohortId, person: ctx.kit.userName(id), rule });
          const staff = [c.leadId, ...(c.coIds || []), ...(c.assessorIds || [])].filter(Boolean);
          for (const id of new Set(staff))
            if (roster.has(id)) add(id, 'staff member is also on the cohort roster');
          if ((c.assessorIds || []).includes(c.leadId)) add(c.leadId, 'lead is also an assessor');
          if ((c.coIds || []).includes(c.leadId)) add(c.leadId, 'lead is also listed as co-trainer');
          for (const [list, name] of [
            [c.coIds || [], 'co-trainer'],
            [c.assessorIds || [], 'assessor'],
          ]) {
            const seen = new Set();
            for (const id of list) {
              if (seen.has(id)) add(id, `listed twice as ${name}`);
              seen.add(id);
            }
          }
          if (ctx.kit.user(c.leadId)?.role === 'student') add(c.leadId, 'lead has the student role');
        }
        return { findings: f };
      },
    );
  },
});
