// L3-005: push notifications a learner controls. B7-079 already delivers class changes to subscribed devices; this adds
// what was missing: a learner screen's worth of choices (class reminders and how early, class changes, weekly review),
// removing a device, and the reminder itself, sent from the server so it arrives with the app closed. Reminders are not
// sent inside the person's quiet hours, and each class sends one reminder per person.
import { l3Service } from '../../lib/l3.js';

export const LEADS = [5, 10, 15, 30, 60];
export const DEFAULT_PREFS = { reminders: true, leadMin: 15, changes: true, weekly: true };
const CHANGE_TYPES = ['session.cancelled', 'session.rescheduled', 'session.started', 'class.missed'];

// Does this person want a push of this type? Unknown types (such as a test push) are always allowed.
export function typeAllowed(prefs, type) {
  const p = { ...DEFAULT_PREFS, ...(prefs || {}) };
  if (type === 'session.reminder') return p.reminders;
  if (type === 'weekly.review') return p.weekly;
  if (CHANGE_TYPES.includes(type)) return p.changes;
  return true;
}

export function cleanPrefs(input, current = DEFAULT_PREFS) {
  const out = { ...DEFAULT_PREFS, ...current };
  for (const k of ['reminders', 'changes', 'weekly']) if (typeof input?.[k] === 'boolean') out[k] = input[k];
  if (input?.leadMin !== undefined) {
    if (!LEADS.includes(input.leadMin)) return null;
    out.leadMin = input.leadMin;
  }
  return out;
}

// Which of these sessions should send a reminder now, for a person who wants `leadMin` minutes of warning.
export const reminderDue = (session, now, leadMin) =>
  session.status === 'scheduled' &&
  session.plannedStart > now &&
  session.plannedStart - now <= leadMin * 60000;

export default l3Service({
  id: 'l3-push-reminders',
  code: 'L3-005',
  order: 7105,
  st: 'K',
  text: 'Push settings per person (reminders and lead time, class changes, weekly review), remove a device, and server-sent class reminders outside quiet hours',
  limit:
    'THE CHOICES, THE SCHEDULE, QUIET HOURS AND THE ONE-REMINDER RULE ARE TESTED HERE WITH A LOCAL STAND-IN FOR THE PUSH SENDER; NO REAL PUSH SERVICE (FCM, APPLE, MOZILLA) HAS BEEN CONTACTED AND NO PHONE HAS RECEIVED ONE. Test: on a phone over HTTPS enable alerts, set the reminder to 5 minutes, schedule a class 6 minutes ahead, close the browser, and wait. iPhones deliver web push only to the app added to the Home Screen.',
  routes(ctx, T) {
    const prefsRow = uid => T('push_prefs').find(x => x.userId === uid);
    const prefsOf = uid => ({ ...DEFAULT_PREFS, ...(prefsRow(uid)?.prefs || {}) });
    const subs = () => ctx.db.t('b7_push_subs');
    const devices = uid => subs().count(s => s.userId === uid);

    ctx.l3Push = { allowed: (uid, type) => typeAllowed(prefsOf(uid), type), prefsOf };

    ctx.route('GET', '/api/v1/learner/push', { need: 'any' }, r => ({
      prefs: prefsOf(r.user.id),
      leads: LEADS,
      devices: devices(r.user.id),
    }));
    ctx.route('PUT', '/api/v1/learner/push', { need: 'any' }, r => {
      const next = cleanPrefs(r.body, prefsOf(r.user.id));
      if (!next) throw new ctx.HttpError(400, 'invalid_lead', { allowed: LEADS });
      const row = prefsRow(r.user.id);
      if (row) T('push_prefs').update(row.id, { prefs: next });
      else T('push_prefs').insert({ userId: r.user.id, prefs: next });
      return { prefs: next, devices: devices(r.user.id) };
    });
    // Removing this browser's subscription (the person turned alerts off, or signed out of a shared computer).
    ctx.route('POST', '/api/v1/learner/push/unsubscribe', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { endpoint: 'str:20..600?' });
      const mine = subs().where(s => s.userId === r.user.id && (!b.endpoint || s.endpoint === b.endpoint));
      for (const s of mine) subs().remove(s.id);
      return { removed: mine.length, devices: devices(r.user.id) };
    });

    let sent = new Set();
    const remind = (now = Date.now()) => {
      let n = 0;
      const upcoming = ctx.kit.sessionsWhere(
        s => s.status === 'scheduled' && s.plannedStart > now && s.plannedStart - now <= 61 * 60000,
      );
      for (const s of upcoming) {
        for (const uid of ctx.kit.rosterOf(s)) {
          const p = prefsOf(uid);
          if (!p.reminders || !reminderDue(s, now, p.leadMin)) continue;
          const key = `${s.id}:${uid}`;
          if (sent.has(key) || T('push_sent').find(x => x.key === key)) continue;
          if (!devices(uid)) continue;
          if ((ctx.b3?.quiet?.heldMs(uid, now) || 0) > 0) continue; // quiet hours: no reminder at all
          sent.add(key);
          T('push_sent').insert({ key, at: now });
          const mins = Math.max(1, Math.round((s.plannedStart - now) / 60000));
          ctx.b7
            ?.pushTo?.(uid, {
              title: s.title,
              body: `Starts in ${mins} minute${mins === 1 ? '' : 's'}.`,
              sessionId: s.id,
              type: 'session.reminder',
            })
            ?.catch?.(() => {});
          n++;
        }
      }
      return n;
    };
    ctx.l3Push.remind = remind;
    ctx.kit.every?.('l3-class-reminders', 60000, () => ({ sent: remind() }), {
      title: 'Class reminder pushes',
    });
    // Old keys are not needed once the class has started.
    ctx.kit.every?.(
      'l3-class-reminders-tidy',
      6 * 3600000,
      () => {
        const old = T('push_sent').where(x => Date.now() - x.at > 36 * 3600000);
        for (const x of old) T('push_sent').remove(x.id);
        sent = new Set();
        return { removed: old.length };
      },
      { title: 'Reminder bookkeeping' },
    );
  },
});
