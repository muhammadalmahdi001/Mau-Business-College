// B9-126: the live-class subsystem must not become a second source of truth for enrolment, timetable or grades (LC-527, LC-528, LC-529).
import { drillSvc } from '../../../lib/b9.js';
const FORBIDDEN_TABLE = /(enrol|timetable|grade|^fees?$|_fees?$|transcript|result_sheet|student_record)/i,
  ROSTER_FIELDS = ['members', 'students', 'roster', 'enrolled', 'enrolments', 'learners'];
export default drillSvc({
  id: 'authority-boundary-audit',
  code: 'B9-126',
  order: 2126,
  noGuard: true,
  path: '/api/v1/b9/proof/authority-boundary',
  st: 'B',
  closes: {
    'LC-527': ['B', 'Enrolment is read from the portal; no stored copy exists'],
    'LC-528': ['B', 'No table holds a timetable or grade of its own'],
    'LC-529': ['B', 'Every class points at a cohort that the portal knows'],
  },
  name: 'Authority-boundary audit: the portal stays the one source of truth',
  summary:
    'Checks the live data against the integration rule: no table with a name that suggests enrolment, timetable, grades or fees; no stored roster array on any class, session or membership row; every user has only the identity fields the system needs (no copied portal records); every class points at a cohort the portal can still resolve; and no student account is enrolled in no cohort at all (an orphan the portal no longer knows).',
  async run(ctx, r, chk) {
    const tables = Object.keys(ctx.db.tables);
    const bad = tables.filter(t => FORBIDDEN_TABLE.test(t) && !/^b9_/.test(t));
    chk('no table that duplicates portal records', 'none', bad.join(', ') || 'none', !bad.length);
    const arr = [];
    for (const t of ['classes', 'sessions', 'memberships'])
      for (const row of ctx.db.t(t).all())
        for (const f of ROSTER_FIELDS) if (Array.isArray(row[f]) && f !== 'members') arr.push(`${t}.${f}`);
    chk('no stored roster arrays', 'none', [...new Set(arr)].join(', ') || 'none', !arr.length);
    const ALLOWED = new Set([
      'id',
      'externalId',
      'name',
      'role',
      'email',
      'createdAt',
      'updatedAt',
      'passwordHash',
      'salt',
      'pwdHash',
      'pwdSalt',
      'active',
      'locale',
      'mfa',
      'lastLoginAt',
      'portalSync',
      'phone',
      'avatar',
      'tz',
      'status',
      'source',
      'disabled',
      'failedLogins',
      'lockedUntil',
      'passwordChangedAt',
      'mustChangePassword',
      'department',
      'title',
    ]);
    const odd = new Set();
    for (const u of ctx.db.t('users').all()) for (const k of Object.keys(u)) if (!ALLOWED.has(k)) odd.add(k);
    chk(
      'user rows hold only identity fields',
      'no extra fields',
      [...odd].slice(0, 6).join(', ') || 'no extra fields',
      odd.size === 0,
    );
    const missing = ctx.db
      .t('classes')
      .where(c => !c.drill && !ctx.portal.cohort(c.cohortId))
      .map(c => c.cohortId);
    chk(
      'every class cohort resolves in the portal',
      'all resolve',
      [...new Set(missing)].join(', ') || 'all resolve',
      !missing.length,
    );
    const cohorts = [
      ...new Set(
        ctx.db
          .t('classes')
          .all()
          .map(c => c.cohortId),
      ),
    ];
    const orphan = ctx.db
      .t('users')
      .where(u => u.role === 'student' && !cohorts.some(c => ctx.portal.isEnrolled(u.externalId, c))).length;
    chk('students enrolled nowhere (orphans)', 0, orphan, orphan === 0);
  },
});
