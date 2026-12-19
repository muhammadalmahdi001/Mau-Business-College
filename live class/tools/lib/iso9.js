// Batch-9 test isolation: removes every pre-existing session (except live ones) and empties the analytic tables so each test file starts from a clean timetable.
export function isolate(ctx) {
  const T = n => ctx.db.t(n);
  for (const s of T('sessions').all()) if (s.status !== 'live') T('sessions').remove(s.id);
  for (const n of [
    'attendance',
    'quizzes',
    'quiz_attempts',
    'feedback',
    'chat',
    'polls',
    'poll_responses',
    'notifications',
    'att_corrections',
    'schedule_history',
    'incidents',
    'rec_views',
    'materials',
    'material_access',
    'recordings',
    'mevents',
    'invites',
    'notif_prefs',
  ])
    for (const r of T(n).all()) T(n).remove(r.id);
}
export const DAYMS = 86400000;
export const past = (daysAgo, hh = 9, mm = 0) => {
  const d = new Date(Date.now() + 3 * 3600000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - daysAgo, hh, mm) - 3 * 3600000;
};
export const rowOf = (rows, k, v) => (rows || []).find(x => x[k] === v);
