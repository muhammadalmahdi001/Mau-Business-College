// B11-051: enrolment and eligibility: a person may join only while enrolled, active and free of portal holds, with the reason given (LC-514).
import { multi, sget } from '../../../lib/b11.js';
export function eligibility(
  user,
  cohortId,
  { enrolled, active = true, holds = [], now = Date.now(), windowStart = null, windowEnd = null },
) {
  const reasons = [];
  if (!active)
    reasons.push({ code: 'inactive', message: 'Your account is not active in the college system.' });
  if (!enrolled) reasons.push({ code: 'not_enrolled', message: 'You are not enrolled in this cohort.' });
  for (const h of holds) {
    if (h.until && h.until < now) continue;
    reasons.push({
      code: 'hold:' + (h.type || 'other'),
      message: h.message || 'There is a hold on your account. Please contact the registry.',
    });
  }
  if (windowStart && now < windowStart)
    reasons.push({ code: 'not_yet', message: 'Your enrolment starts later.' });
  if (windowEnd && now > windowEnd) reasons.push({ code: 'expired', message: 'Your enrolment has ended.' });
  return { eligible: reasons.length === 0, reasons };
}
export default multi({
  id: 'enrolment-eligibility',
  code: 'B11-051',
  group: 'integ11',
  order: 4151,
  who: ['admin', 'trainer'],
  st: 'B',
  limit:
    'Holds and enrolment windows are read from the portal sync fields “holds”, “enrolledFrom” and “enrolledUntil” when the portal sends them; the real portal’s field names may differ.',
  closes: {
    'LC-514': [
      'K',
      'Eligibility (enrolled, active, no hold, inside the enrolment window) is decided with reasons and applied at join; the portal’s own field names may need a mapping',
    ],
  },
  name: 'Enrolment and eligibility with reasons, applied at join',
  summary:
    'Decides whether a student may join: active in the college system, enrolled in the cohort, no unexpired hold (fees, discipline, records), inside the enrolment dates. A refused student sees the reason in plain words. Administrators can list who in a cohort is not eligible, and why.',
  actions: [
    sget(
      'Who is not eligible',
      '/api/v1/b11/portal/eligibility?cohortId=C2026-ICT',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'name', label: 'Student' },
          { key: 'reason', label: 'Reason' },
        ],
      },
      { who: ['admin', 'trainer'], fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }] },
    ),
  ],
  routes(ctx) {
    const snapUser = ext => ctx.b3?.portal?.snapshot?.users?.find(u => u.externalId === ext) || {};
    const check = (user, cohortId) => {
      const p = ctx.portal.profile(user.externalId);
      const sn = snapUser(user.externalId);
      return eligibility(user, cohortId, {
        enrolled: ctx.portal.isEnrolled(user.externalId, cohortId),
        active: !!p && p.active !== false,
        holds: sn.holds || [],
        windowStart: sn.enrolledFrom || null,
        windowEnd: sn.enrolledUntil || null,
      });
    };
    ctx.joinChecks.push(r => {
      if (r.user.role !== 'student') return;
      const e = check(r.user, r.cls.cohortId);
      if (!e.eligible) {
        ctx.db.t('b11_eligibility_refusals').insert({
          userId: r.user.id,
          cohortId: r.cls.cohortId,
          codes: e.reasons.map(x => x.code),
          ts: Date.now(),
        });
        throw new ctx.HttpError(403, 'not_eligible', { reasons: e.reasons });
      }
    });
    ctx.route('GET', '/api/v1/b11/portal/eligibility', { need: 'any', roles: ['admin', 'trainer'] }, r => {
      const id = r.query.cohortId;
      if (!id || !ctx.portal.cohort(id)) throw new ctx.HttpError(400, 'unknown_cohortId');
      ctx.kit.needCohort(r, id);
      const rows = [];
      for (const ext of ctx.portal.cohortMembers(id)) {
        const u = ctx.db.t('users').find(x => x.externalId === ext) || { externalId: ext, role: 'student' };
        const e = check(u, id);
        if (!e.eligible)
          rows.push({
            externalId: ext,
            name: ctx.portal.profile(ext)?.name || ext,
            reason: e.reasons.map(x => x.message).join(' '),
          });
      }
      return { result: { rows } };
    });
  },
});
