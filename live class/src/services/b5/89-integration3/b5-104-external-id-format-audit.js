// B5-104: accounts whose portal id does not match the expected format for their role, before they cause a failed sync or a wrong match.
import { svc, get, tbl } from '../../../lib/b5.js';
const DEF = {
  student: /^[A-Za-z]{2,4}\d{3,}$/,
  trainer: /^[A-Za-z]{2,4}\d{3,}$/,
  admin: /^[A-Za-z]{2,4}\d{3,}$/,
  auditor: /^[A-Za-z]{2,4}\d{3,}$/,
};
export default svc({
  id: 'external-id-format-audit',
  code: 'B5-104',
  group: 'integration3',
  order: 482,
  who: ['admin'],
  name: 'Portal id format audit: ids that do not look like portal ids',
  summary:
    'Checks every account’s external id against the pattern for its role (letters then at least three digits by default; pass your own pattern to test a stricter rule, e.g. ^ST\\d{4}$ for students). Also flags ids that differ only by case, which usually means a duplicate account.',
  actions: [
    get(
      'Audit',
      '/api/v1/b5/integration/id-format',
      tbl('rows', 'externalId|Portal id', 'role|Role', 'name|Name', 'problem|Problem'),
      {
        fields: [
          {
            name: 'studentPattern',
            label: 'Student pattern (regex, optional)',
            type: 'text',
            optional: true,
          },
        ],
      },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/integration/id-format', { need: 'admin' }, r => {
      let sp = DEF.student;
      if (r.query.studentPattern) {
        try {
          sp = new RegExp(String(r.query.studentPattern).slice(0, 80));
        } catch {
          throw new ctx.HttpError(400, 'invalid_pattern');
        }
      }
      const rows = [],
        seen = new Map();
      for (const u of ctx.db.t('users').all()) {
        const re = u.role === 'student' ? sp : DEF[u.role] || DEF.student;
        if (!re.test(u.externalId))
          rows.push({
            externalId: u.externalId,
            role: u.role,
            name: u.name,
            problem: 'does not match the expected format',
          });
        const low = String(u.externalId).toLowerCase();
        if (seen.has(low))
          rows.push({
            externalId: u.externalId,
            role: u.role,
            name: u.name,
            problem: `differs only by case from ${seen.get(low)}`,
          });
        else seen.set(low, u.externalId);
      }
      return { rows, count: rows.length, checked: ctx.db.t('users').count() };
    });
  },
});
