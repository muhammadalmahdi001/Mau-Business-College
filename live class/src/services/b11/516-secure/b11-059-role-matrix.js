// B11-059: the role-capability matrix: what each role may do, editable by the administrator, with a safety floor that cannot be removed (LC-004, LC-493).
import { multi, sget, act, kvGet, kvSet } from '../../../lib/b11.js';
export const ROLES = ['lead', 'co', 'assessor', 'student', 'observer', 'guest', 'admin'];
export const CAPS = [
  {
    id: 'chat.send',
    label: 'Send chat messages',
    routes: [['POST', /\/chat$/]],
    default: ['lead', 'co', 'assessor', 'student', 'admin'],
  },
  {
    id: 'hand.raise',
    label: 'Raise a hand',
    routes: [['POST', /\/hand\/raise$/]],
    default: ['lead', 'co', 'student', 'admin'],
  },
  {
    id: 'poll.answer',
    label: 'Answer polls',
    routes: [['POST', /\/polls\/[^/]+\/submit$/]],
    default: ['lead', 'co', 'student', 'admin'],
  },
  {
    id: 'reaction.send',
    label: 'Send reactions',
    routes: [['POST', /\/reactions$/]],
    default: ['lead', 'co', 'student', 'observer', 'admin'],
  },
  {
    id: 'question.ask',
    label: 'Ask questions',
    routes: [['POST', /\/questions$/]],
    default: ['lead', 'co', 'student', 'admin'],
  },
  {
    id: 'poll.create',
    label: 'Create polls',
    routes: [['POST', /\/polls$/]],
    default: ['lead', 'co', 'admin'],
  },
  {
    id: 'material.upload',
    label: 'Upload materials',
    routes: [['POST', /\/materials$/]],
    default: ['lead', 'co', 'admin'],
  },
  {
    id: 'recording.control',
    label: 'Start and stop recording',
    routes: [['POST', /\/recording\/(start|stop)$/]],
    default: ['lead', 'co', 'admin'],
  },
  {
    id: 'waiting.admit',
    label: 'Admit from the waiting room',
    routes: [['POST', /\/waiting\/[^/]+\/(admit|reject)$/]],
    default: ['lead', 'co', 'admin'],
  },
  {
    id: 'mute.others',
    label: 'Mute other people',
    routes: [['POST', /\/media\/mute(-all|\/[^/]+)$/]],
    default: ['lead', 'co', 'admin'],
  },
  {
    id: 'share.screen',
    label: 'Share the screen',
    routes: [['POST', /\/screenshare\/start$/]],
    default: ['lead', 'co', 'student', 'admin'],
  },
];
export const FLOOR = {
  'recording.control': ['lead', 'admin'],
  'waiting.admit': ['lead', 'admin'],
  'mute.others': ['lead', 'admin'],
};
export const effective = (overrides = {}) =>
  Object.fromEntries(
    CAPS.map(c => [c.id, [...new Set([...(overrides[c.id] ?? c.default), ...(FLOOR[c.id] || [])])]]),
  );
export function validateMatrix(m) {
  const errs = [];
  for (const [cap, roles] of Object.entries(m || {})) {
    if (!CAPS.some(c => c.id === cap)) {
      errs.push('unknown capability ' + cap);
      continue;
    }
    if (!Array.isArray(roles) || roles.some(r => !ROLES.includes(r))) errs.push('unknown role in ' + cap);
  }
  return errs;
}
export default multi({
  id: 'role-matrix',
  code: 'B11-059',
  group: 'secure11',
  order: 4159,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-004': [
      'B',
      'The capability matrix per role (seven roles, eleven capabilities) is editable by the administrator and enforced on every matching route; a safety floor keeps lead and admin able to run the class',
    ],
    'LC-493': [
      'B',
      'Role capabilities for chat, hand-raise, polls, questions, reactions, materials, recording, admission, muting and sharing are configurable and enforced; the floor for recording, admission and muting cannot be removed',
    ],
  },
  name: 'Role capability matrix: editable, enforced, with a safety floor',
  summary:
    'A table of roles against capabilities. The administrator ticks or unticks a cell; every route that implements a capability checks the table on every call and answers 403 with the capability name when the role lacks it. Recording control, admission and muting always stay with the lead trainer and administrator. Every change is recorded in the ledger.',
  actions: [
    sget(
      'Role matrix',
      '/api/v1/b11/roles/matrix',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const KEY = 'b11:rolematrix';
    const get = () => effective(kvGet(ctx, KEY, {}));
    ctx.hooks.around.push(async (r, route, next) => {
      if (r.access?.relation) {
        const cap = CAPS.find(c => c.routes.some(([m, re]) => m === route.method && re.test(r.path)));
        if (cap && !get()[cap.id].includes(r.access.relation)) {
          ctx.db
            .t('b11_role_denials')
            .insert({ cap: cap.id, relation: r.access.relation, userId: r.user?.id, ts: Date.now() });
          throw new ctx.HttpError(403, 'capability_not_granted', {
            capability: cap.id,
            role: r.access.relation,
          });
        }
      }
      return next();
    });
    ctx.b11 = ctx.b11 || {};
    ctx.b11.can = (relation, capId) => (get()[capId] || []).includes(relation);
    ctx.route('GET', '/api/v1/b11/roles/matrix', { need: 'admin' }, () => ({
      result: {
        roles: ROLES,
        capabilities: CAPS.map(c => ({ id: c.id, label: c.label, floor: FLOOR[c.id] || [] })),
        matrix: get(),
        defaults: effective({}),
      },
    }));
    ctx.route('PUT', '/api/v1/b11/roles/matrix', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { matrix: 'obj' });
      const errs = validateMatrix(b.matrix);
      if (errs.length) throw new ctx.HttpError(422, 'matrix_invalid', { errors: errs });
      const before = kvGet(ctx, KEY, {});
      const next = { ...before, ...b.matrix };
      kvSet(ctx, KEY, next);
      ctx.log.audit(r, 'roles.matrix_changed', { before, after: next });
      return { result: { matrix: get() } };
    });
    ctx.route('POST', '/api/v1/b11/roles/matrix/reset', { need: 'admin' }, r => {
      kvSet(ctx, KEY, {});
      ctx.log.audit(r, 'roles.matrix_reset', {});
      return { result: { matrix: get() } };
    });
  },
});
