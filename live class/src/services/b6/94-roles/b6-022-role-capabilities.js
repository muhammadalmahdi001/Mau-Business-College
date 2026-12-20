// B6-022: admin-set capability flags (chat, raise hand, answer polls) per role. Every role still counts toward the 21-person limit; the limit and staff powers cannot be changed here.
import { svc, get, tbl, F } from '../../../lib/b6.js';
const ROLES = ['student', 'observer', 'guest', 'assessor', 'co'],
  CAPS = ['chat', 'hand', 'poll'];
const DEF = {
  student: { chat: true, hand: true, poll: true },
  observer: { chat: false, hand: false, poll: false },
  guest: { chat: true, hand: true, poll: false },
  assessor: { chat: true, hand: true, poll: true },
  co: { chat: true, hand: true, poll: true },
};
export default svc({
  id: 'role-capabilities',
  code: 'B6-022',
  group: 'roles6',
  order: 630,
  who: ['admin'],
  name: 'Role capabilities: configurable chat, hand-raise and poll rights per role, limit untouched',
  closes: {
    'LC-004': [
      'P',
      'Capability flags per role are configurable; the role list itself is still fixed in code',
    ],
    'LC-493': [
      'P',
      'Role capability configuration for chat, hand-raise and polls; media and staff powers are not configurable',
    ],
  },
  st: 'P',
  limit:
    'Only chat, hand-raise and poll-answer rights are configurable and enforced. The set of roles is fixed in code, and microphone, camera and screen rights still come from the class policy.',
  summary:
    'The matrix below is enforced on the chat, hand-raise and poll-answer routes for the matching room role. Staff (lead, admin) always keep every right, and a save that would remove chat from every non-observer role is refused.',
  actions: [
    get(
      'Matrix',
      '/api/v1/b6/roles/capabilities',
      tbl(
        'rows',
        'role|Role',
        'chat|Chat|bool',
        'hand|Raise hand|bool',
        'poll|Answer polls|bool',
        'counts|Counts toward 21|bool',
      ),
      { auto: true },
    ),
    {
      id: 'set',
      label: 'Change one right',
      who: ['admin'],
      method: 'PUT',
      path: '/api/v1/b6/roles/capabilities',
      fields: [
        F.sel('role', 'Role', ROLES, 'guest', { optional: false }),
        F.sel('cap', 'Right', CAPS, 'chat', { optional: false }),
        F.bool('allowed', true),
      ],
      render: {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'role', label: 'Role' },
          { key: 'chat', label: 'Chat', fmt: 'bool' },
          { key: 'hand', label: 'Hand', fmt: 'bool' },
          { key: 'poll', label: 'Poll', fmt: 'bool' },
        ],
      },
    },
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('role-capabilities', { matrix: DEF });
    const m = () => ({ ...DEF, ...(cfg.get().matrix || {}) });
    ctx.roleCaps = { allowed: (role, cap) => (m()[role] ? m()[role][cap] !== false : true) };
    const route = [
      [/\/chat$/, 'POST', 'chat'],
      [/\/hand$/, 'POST', 'hand'],
      [/\/polls\/[^/]+\/(respond|answer|submit)$/, 'POST', 'poll'],
    ];
    ctx.hooks.around.push(async (r, rt, next) => {
      if (r.method === 'POST' && r.member && r.session) {
        const hit = route.find(x => x[0].test(r.path));
        const role = r.member.role;
        if (
          hit &&
          !['lead', 'admin'].includes(role) &&
          r.access?.relation !== 'admin' &&
          !ctx.roleCaps.allowed(role, hit[2])
        )
          throw new ctx.HttpError(403, 'role_right_disabled', { role, right: hit[2] });
      }
      return next();
    });
    const rows = () => Object.entries(m()).map(([role, c]) => ({ role, ...c, counts: true }));
    ctx.route('GET', '/api/v1/b6/roles/capabilities', { need: 'admin' }, () => ({
      rows: rows(),
      limit: ctx.cfg.hardLimit,
    }));
    ctx.route('PUT', '/api/v1/b6/roles/capabilities', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        role: 'enum:' + ROLES.join('|'),
        cap: 'enum:' + CAPS.join('|'),
        allowed: 'bool',
      });
      const next = JSON.parse(JSON.stringify(m()));
      next[b.role][b.cap] = b.allowed;
      if (b.cap === 'chat' && !Object.entries(next).some(([k, v]) => k !== 'observer' && v.chat))
        throw new ctx.HttpError(400, 'at_least_one_role_must_keep_chat');
      cfg.set({ matrix: next });
      ctx.log.audit(r, 'b6.role_caps.changed', b);
      return { rows: rows() };
    });
  },
});
