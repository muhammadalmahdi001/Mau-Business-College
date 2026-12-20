// B6-073: turns the claims an identity provider sends (subject, name, roles, groups) into this system’s external id, name, role and cohorts using a mapping you define; a dry run shows the result before any login uses it.
import { svc, act, get, kv, F } from '../../../lib/b6.js';
const ROLES = ['student', 'trainer', 'admin', 'auditor'];
export const mapClaims = (claims, m) => {
  const pick = p =>
    String(p || '')
      .split('.')
      .reduce((o, k) => (o == null ? o : o[k]), claims);
  const ext = pick(m.externalId);
  if (!ext) return { ok: false, reason: 'missing_external_id_claim' };
  const raw = [].concat(pick(m.roles) ?? []).map(String);
  const roles = raw.map(x => m.roleMap?.[x]).filter(Boolean);
  if (!roles.length) return { ok: false, reason: 'no_mapped_role', received: raw };
  const order = ['admin', 'auditor', 'trainer', 'student'];
  const role = order.find(x => roles.includes(x));
  const cohorts = []
    .concat(pick(m.cohorts) ?? [])
    .map(String)
    .map(c => m.cohortMap?.[c] ?? c);
  return {
    ok: true,
    identity: { externalId: String(ext), name: String(pick(m.name) || ext), role, cohorts },
  };
};
export default svc({
  id: 'sso-claim-mapper',
  code: 'B6-073',
  group: 'portal6',
  order: 721,
  who: ['admin'],
  name: 'SSO claim mapper: identity-provider claims to external id, role and cohorts, with dry run',
  closes: { 'LC-531': ['B', 'Identity-provider-neutral claim mapping with validation and dry run'] },
  summary:
    'Define which claim holds the external id, name, roles and groups, and how provider role names map to student/trainer/admin/auditor. The highest mapped role wins; an unmapped role is refused. “Dry run” shows the identity that would be created from sample claims.',
  actions: [
    act('set', 'Save mapping', 'PUT', '/api/v1/b6/sso/mapping', kv(), {
      fields: [
        F.text('externalId', 'Claim for external id', { default: 'sub' }),
        F.text('name', 'Claim for name', { default: 'name' }),
        F.text('roles', 'Claim for roles', { default: 'roles' }),
        F.text('cohorts', 'Claim for groups', { default: 'groups' }),
        F.text('roleMap', 'Role map as JSON, e.g. {"Learner":"student","Faculty":"trainer"}', {
          optional: false,
        }),
      ],
    }),
    act('dry', 'Dry run', 'POST', '/api/v1/b6/sso/mapping/dry-run', kv(), {
      fields: [F.text('claims', 'Sample claims (JSON)', { optional: false })],
    }),
    get('Current mapping', '/api/v1/b6/sso/mapping', kv(), { auto: true }),
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('sso-claims', {
      externalId: 'sub',
      name: 'name',
      roles: 'roles',
      cohorts: 'groups',
      roleMap: {},
      cohortMap: {},
    });
    ctx.ssoMap = claims => mapClaims(claims, cfg.get());
    ctx.route('GET', '/api/v1/b6/sso/mapping', { need: 'admin' }, () => cfg.get());
    ctx.route('PUT', '/api/v1/b6/sso/mapping', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        externalId: 'str:1..60?',
        name: 'str:1..60?',
        roles: 'str:1..60?',
        cohorts: 'str:1..60?',
        roleMap: 'str:2..2000',
      });
      let rm;
      try {
        rm = JSON.parse(b.roleMap);
      } catch {
        throw new ctx.HttpError(400, 'roleMap_must_be_json');
      }
      const bad = Object.values(rm).filter(x => !ROLES.includes(x));
      if (bad.length) throw new ctx.HttpError(400, 'unknown_target_role', { bad, allowed: ROLES });
      const v = cfg.set({ ...b, roleMap: rm });
      ctx.log.audit(r, 'b6.sso.mapping', { roleMap: rm });
      return v;
    });
    ctx.route('POST', '/api/v1/b6/sso/mapping/dry-run', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { claims: 'str:2..5000' });
      let c;
      try {
        c = JSON.parse(b.claims);
      } catch {
        throw new ctx.HttpError(400, 'claims_must_be_json');
      }
      return mapClaims(c, cfg.get());
    });
  },
});
