// B4-085: resolves who would actually receive a broadcast to a cohort/role (minus inactive, muted and e-mail-off people) before anything is sent.
import { svc, get, tbl, F } from '../../../lib/b4.js';
export default svc({
  id: 'audience-resolver-preview',
  code: 'B4-085',
  group: 'comms2',
  order: 330,
  who: ['trainer', 'admin'],
  name: 'Audience resolver preview: real recipients of a broadcast, with mutes and e-mail opt-outs',
  summary:
    'For a cohort and audience (students, staff of its classes, or both) and a notification type: counts people who would get the portal notification, those who muted that type (mandatory types ignore mutes), those with e-mail switched off, and inactive accounts that are skipped. Nothing is sent.',
  actions: [
    get(
      'Preview audience',
      '/api/v1/b4/comms/audience',
      tbl('sample', 'name|Recipient', 'role|Role', 'email|E-mail', 'muted|Muted type|bool'),
      {
        fields: [
          F.cohort({}),
          F.sel('audience', 'Audience', ['students', 'staff', 'all'], 'students'),
          F.text('type', 'Notification type', { default: 'b4.broadcast' }),
        ],
        note: 'summary',
      },
    ),
  ],
  init(ctx) {
    const MAND = ['session.cancelled', 'session.rescheduled', 'attendance.dispute.decision'];
    ctx.route('GET', '/api/v1/b4/comms/audience', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, {
        cohortId: 'str:1..40',
        audience: 'enum:students|staff|all?',
        type: 'str:1..60?',
      });
      ctx.kit.needCohort(r, b.cohortId);
      const aud = b.audience || 'students',
        type = b.type || 'b4.broadcast';
      const ids = new Set();
      if (aud !== 'staff') for (const u of ctx.kit.cohortUserIds(b.cohortId)) ids.add(u);
      if (aud !== 'students')
        for (const c of ctx.db.t('classes').where(c => c.cohortId === b.cohortId))
          for (const u of [c.leadId, ...(c.coIds || []), ...(c.assessorIds || [])]) ids.add(u);
      let inactive = 0,
        muted = 0,
        emailOff = 0;
      const rows = [];
      for (const id of ids) {
        const u = ctx.kit.user(id);
        if (!u?.active) {
          inactive++;
          continue;
        }
        const p = ctx.db.t('notif_prefs').find(x => x.userId === id);
        const mu = !!p?.muted?.includes(type) && !MAND.includes(type);
        const eo = p?.email === false;
        if (mu) muted++;
        if (eo) emailOff++;
        rows.push({ name: u.name, role: u.role, email: eo ? 'off' : 'on', muted: mu });
      }
      const get = rows.filter(x => !x.muted).length;
      return {
        total: ids.size,
        inactive,
        muted,
        emailOff,
        receive: get,
        sample: rows.slice(0, 50),
        summary: `${get} of ${ids.size} people would be notified; ${muted} muted this type, ${inactive} inactive, ${emailOff} have e-mail off.`,
      };
    });
  },
});
