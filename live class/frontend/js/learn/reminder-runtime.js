// Class reminders for learners, running for the whole time the app is open. Reads the upcoming classes,
// asks lib/reminders.js what is due, and shows an operating-system notification when the person allowed it,
// or an in-app message when not. Re-reads every five minutes so a moved or cancelled class is picked up.
import { api } from '../core/api.js';
import { toast } from '../ui/toast.js';
import { createReminderScheduler } from './lib/reminders.js';
import { fmtClock } from './lib/time.js';
import { learnPrefs } from './prefs-sync.js';
import { ZONE, safeStorage } from './common.js';
import { lt } from './i18n.js';

let timer = null;
let scheduler = null;

export const notificationState = () =>
  typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;

export async function askNotificationPermission() {
  if (notificationState() === 'unsupported') return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

function notify(message, r) {
  const href = `#/classes/${r.sessionId}`;
  if (notificationState() === 'granted') {
    try {
      const n = new Notification(message.title, { body: message.body, tag: message.tag, icon: '/icon.svg' });
      n.onclick = () => {
        window.focus();
        location.hash = href;
        n.close();
      };
      return;
    } catch {
      /* some phones only allow notifications through a service worker: fall through to the in-app message */
    }
  }
  toast(`${message.title}: ${message.body}`, {
    ms: 12000,
    action: { label: lt('Open'), run: () => (location.hash = href) },
  });
}

export async function refreshReminders() {
  const p = learnPrefs.get();
  if (!scheduler)
    scheduler = createReminderScheduler({ notify, storage: safeStorage(), clock: ts => fmtClock(ts, ZONE) });
  try {
    const dash = await api.get('/api/v1/dashboard/student');
    return scheduler.sync(dash.upcoming, { leadMin: p.reminderLead, enabled: p.reminders });
  } catch {
    return [];
  }
}

export function startReminders() {
  stopReminders();
  refreshReminders();
  timer = setInterval(refreshReminders, 5 * 60000);
  const unsub = learnPrefs.subscribe(() => refreshReminders());
  return () => {
    unsub();
    stopReminders();
  };
}

export function stopReminders() {
  clearInterval(timer);
  timer = null;
  scheduler?.stop();
  scheduler = null;
}
