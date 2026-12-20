// B6-032: after a grace period, admin and auditor accounts that have not enrolled in TOTP can only reach the enrolment, account and sign-out routes.
import { svc, get, tbl } from '../../../lib/b6.js';
const DEF = { enforce: true, graceDays: 14, roles: ['admin', 'auditor'] };
export default svc({
  id: 'mfa-enrolment-enforcer',
  code: 'B6-032',
  group: 'security6',
  order: 651,
  who: ['admin'],
  name: 'MFA enrolment enforcer: privileged accounts must enrol after a grace period',
  closes: {
    'LC-367': [
      'B',
      'Privileged accounts without TOTP are restricted to enrolment once the grace period ends',
    ],
  },
  summary:
    'The grace period starts the first time this service runs. Afterwards, an admin or auditor without a confirmed TOTP device gets 403 “mfa_enrolment_required” on every route except MFA enrolment, account details and sign-out. The list shows who is affected and the days left.',
  actions: [
    get(
      'Privileged accounts',
      '/api/v1/b6/security/mfa-status',
      tbl('rows', 'name|Account', 'role|Role', 'enrolled|Enrolled|bool', 'daysLeft|Days of grace left'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('mfa-enforcer', DEF);
    const K = ctx.db.t('kv');
    const start = () => {
      const k = 'b6:mfa:start';
      return (K.get(k) || K.insert({ id: k, v: Date.now() })).v;
    };
    start();
    const enrolled = u => !!ctx.db.t('mfa').find(x => x.userId === u.id && x.confirmed);
    const left = () => Math.ceil((start() + cfg.get().graceDays * 864e5 - Date.now()) / 864e5);
    const ok = /^\/api\/v1\/(auth\/|b3\/catalog|account|me)/;
    ctx.hooks.around.push(async (r, rt, next) => {
      const c = cfg.get();
      if (
        c.enforce &&
        r.user &&
        c.roles.includes(r.user.role) &&
        left() <= 0 &&
        !enrolled(r.user) &&
        !ok.test(r.path)
      )
        throw new ctx.HttpError(403, 'mfa_enrolment_required');
      return next();
    });
    ctx.route('GET', '/api/v1/b6/security/mfa-status', { need: 'admin' }, () => ({
      graceDaysLeft: Math.max(0, left()),
      rows: ctx.db
        .t('users')
        .where(u => u.active && cfg.get().roles.includes(u.role))
        .map(u => ({ name: u.name, role: u.role, enrolled: enrolled(u), daysLeft: Math.max(0, left()) })),
    }));
  },
});
