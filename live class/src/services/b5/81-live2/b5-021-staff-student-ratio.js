// B5-021: active students per active staff member, with the number of extra helpers needed to stay under a limit.
import { svc, get, kv, lib } from '../../../lib/b5.js';
export default svc({
  id: 'staff-student-ratio',
  code: 'B5-021',
  group: 'live2',
  scope: 'session',
  order: 326,
  who: ['staff'],
  name: 'Staff-to-student ratio with co-host recommendation',
  summary:
    'Active students ÷ active staff (lead, co-trainers, assessors present). Above the limit (default 20 students per staff member) it states how many more staff would bring the ratio back under it.',
  actions: [
    get('Ratio', '/api/v1/sessions/:sid/b5/staff-ratio', kv(), {
      auto: true,
      fields: [
        { name: 'limit', label: 'Max students per staff', type: 'number', default: 20, optional: true },
      ],
    }),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route('GET', '/api/v1/sessions/:sid/b5/staff-ratio', { need: 'staff' }, r => {
      const limit = D.int(r.query.limit, 20, 1, 200);
      const act = ctx.kit.membersOf(r.session.id, m => m.state === 'active');
      const st = act.filter(m => m.role !== 'student').length,
        stu = act.filter(m => m.role === 'student').length;
      const need = Math.max(0, Math.ceil(stu / limit) - st);
      return {
        students: stu,
        staff: st,
        ratio: st ? Math.round((10 * stu) / st) / 10 : null,
        limit,
        ok: need === 0 && st > 0,
        extraStaffNeeded: st ? need : Math.max(1, need),
        advice: need ? `Add ${need} more staff member(s) or split into breakouts.` : 'Ratio within limit.',
      };
    });
  },
});
