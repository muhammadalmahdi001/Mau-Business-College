// Entry point: boots the session, builds the shell, registers routes and starts the router.
import { h, clear } from './core/dom.js';
import { api, onAuthLost } from './core/api.js';
import { app, applyPrefs } from './core/state.js';
import { loadMe, cachedMe } from './core/session.js';
import { defineRoute, startRouter } from './core/router.js';
import { buildShell } from './layout/shell.js';
import { renderLogin } from './views/login.js';
import { embedInit } from './embed.js';
import { empty } from './ui/empty.js';
import { toast } from './ui/toast.js';
import { icon } from './core/icons.js';
import { applyLang } from './core/i18n.js';
import { installShortcuts } from './core/shortcuts.js';
import { openPalette } from './ui/palette.js';
import { initOffline } from './core/offline.js';

applyPrefs();
applyLang();
const root = document.getElementById('app');
let shell = null,
  router = null,
  me = null,
  removeShortcuts = null;
initOffline();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

const L = path => () => import(path);
const ADMIN = ['admin'];
const STAFF = ['trainer', 'admin'];

defineRoute('/', { title: 'Home', load: L('./views/home.js') });
defineRoute('/schedule', { title: 'Schedule', load: L('./views/schedule.js') });
defineRoute('/class/new', { title: 'New class', roles: STAFF, load: L('./views/class-create.js') });
defineRoute('/classes/:sid', { title: 'Class', load: L('./views/class-detail.js') });
defineRoute('/classes/:sid/summary', { title: 'Class summary', load: L('./views/class-summary.js') });
defineRoute('/class/:sid', { title: 'Classroom', load: L('./views/classroom.js'), keepScroll: true });
defineRoute('/classes/:sid/feedback', { title: 'Feedback', load: L('./views/feedback.js') });
defineRoute('/results', { title: 'Feedback and results', roles: ['student'], load: L('./views/results.js') });
defineRoute('/ready', { title: 'Get ready', roles: ['student'], load: L('./views/ready.js') });
defineRoute('/join', { title: 'Join with an invitation', load: L('./views/join.js') });
defineRoute('/styleguide', { title: 'Style guide', load: L('./views/styleguide.js') });
const LEARNER = ['student'];
defineRoute('/plan', { title: 'Planner', roles: LEARNER, load: L('./views/learn/planner.js') });
defineRoute('/notes', { title: 'My notes', roles: LEARNER, load: L('./views/learn/notes.js') });
defineRoute('/notes/:sid', { title: 'Note', roles: LEARNER, load: L('./views/learn/note-editor.js') });
defineRoute('/quizzes', { title: 'Quizzes', roles: LEARNER, load: L('./views/learn/quiz-centre.js') });
defineRoute('/quizzes/:qid/review', {
  title: 'Quiz review',
  roles: LEARNER,
  load: L('./views/learn/quiz-review.js'),
});
defineRoute('/class/:sid/quiz/:qid', {
  title: 'Quiz',
  roles: LEARNER,
  load: L('./views/learn/quiz-attempt.js'),
});
defineRoute('/study/:sid', { title: 'Study sheet', roles: LEARNER, load: L('./views/learn/study.js') });
defineRoute('/watch/:sid/:rid', { title: 'Study player', roles: LEARNER, load: L('./views/learn/watch.js') });
defineRoute('/flashcards', { title: 'Flashcards', roles: LEARNER, load: L('./views/learn/flashcards.js') });
defineRoute('/progress', { title: 'My progress', roles: LEARNER, load: L('./views/learn/progress.js') });
defineRoute('/achievements', {
  title: 'Achievements',
  roles: LEARNER,
  load: L('./views/learn/achievements.js'),
});
defineRoute('/preferences', {
  title: 'Preferences',
  roles: LEARNER,
  load: L('./views/learn/preferences.js'),
});
defineRoute('/start', { title: 'Getting started', roles: LEARNER, load: L('./views/learn/start.js') });
defineRoute('/glossary', { title: 'Glossary', roles: LEARNER, load: L('./views/learn/glossary.js') });
defineRoute('/practice', { title: 'Practise', roles: LEARNER, load: L('./views/learn/practice.js') });
defineRoute('/my-progress', {
  title: 'My progress',
  roles: LEARNER,
  load: L('./views/learn/my-progress.js'),
});
defineRoute('/week', { title: 'My week', roles: LEARNER, load: L('./views/learn/week.js') });
defineRoute('/study-timer', {
  title: 'Study timer',
  roles: LEARNER,
  load: L('./views/learn/study-timer.js'),
});
defineRoute('/fix', { title: 'Fix a problem', roles: LEARNER, load: L('./views/learn/fix-problem.js') });
defineRoute('/connection', {
  title: 'Connection test',
  roles: LEARNER,
  load: L('./views/learn/connection.js'),
});
defineRoute('/my-data', { title: 'My data', roles: LEARNER, load: L('./views/learn/my-data.js') });
defineRoute('/dates', { title: 'Key dates', roles: LEARNER, load: L('./views/learn/key-dates.js') });
defineRoute('/accessibility', {
  title: 'Accessibility',
  roles: LEARNER,
  load: L('./views/learn/accessibility.js'),
});
defineRoute('/revision/:id', {
  title: 'Revision plan',
  roles: LEARNER,
  load: L('./views/learn/revision.js'),
});
defineRoute('/find', { title: 'Find anything', roles: LEARNER, load: L('./views/learn/find.js') });
defineRoute('/offline', {
  title: 'Offline centre',
  roles: LEARNER,
  load: L('./views/learn/offline-centre.js'),
});
defineRoute('/replays', { title: 'Replays', load: L('./views/replays.js') });
defineRoute('/attendance', { title: 'Attendance', load: L('./views/attendance.js') });
defineRoute('/notifications', { title: 'Notifications', load: L('./views/notifications.js') });
defineRoute('/account', { title: 'Profile and privacy', load: L('./views/account.js') });
defineRoute('/help', { title: 'Help and devices', load: L('./views/help.js') });
defineRoute('/tools', { title: 'Insights and reports', roles: STAFF, load: L('./views/tools.js') });
defineRoute('/admin', { title: 'Administration', roles: ADMIN, load: L('./views/admin/index.js') });
defineRoute('/admin/:tab', { title: 'Administration', roles: ADMIN, load: L('./views/admin/index.js') });
defineRoute('/reports', { title: 'Reports', roles: ADMIN, load: L('./views/reports.js') });
defineRoute('/quiz-tools', {
  title: 'Quiz tools',
  roles: ['trainer', 'admin'],
  load: L('./views/quiz-tools.js'),
});
defineRoute('/comfort', {
  title: 'Comfort settings',
  roles: ['student', 'trainer', 'admin'],
  load: L('./views/learn/comfort.js'),
});
defineRoute('/cohort-insights', {
  title: 'Cohort insights',
  roles: ['trainer', 'admin'],
  load: L('./views/cohort-insights.js'),
});
defineRoute('/report-library', {
  title: 'Report library',
  roles: ['trainer', 'admin', 'auditor'],
  load: L('./views/report-library.js'),
});
defineRoute('/office-hours', {
  title: 'Office hours',
  roles: ['student', 'trainer', 'admin'],
  load: L('./views/office-hours.js'),
});
defineRoute('/learning-support', {
  title: 'Learning support',
  roles: ['trainer', 'admin'],
  load: L('./views/learning-support.js'),
});
defineRoute('/planning', {
  title: 'Planning',
  roles: ['trainer', 'admin'],
  load: L('./views/trainer-planning.js'),
});
defineRoute('/incident-desk', {
  title: 'Incident desk',
  roles: ['trainer', 'admin'],
  load: L('./views/incident-desk.js'),
});
defineRoute('/repeat-class', {
  title: 'Repeat a class',
  roles: ['trainer', 'admin'],
  load: L('./views/repeat-class.js'),
});
defineRoute('/my-certificate', {
  title: 'My certificate',
  roles: ['student'],
  load: L('./views/my-certificate.js'),
});
defineRoute('/audit', { title: 'Audit ledger', roles: ['auditor'], load: L('./views/audit.js') });

function showLogin(notice) {
  shell?.dispose();
  shell = null;
  router = null;
  renderLogin(root, {
    notice,
    onSignedIn: user => {
      me = user;
      app.set({ me });
      try {
        localStorage.setItem('lc_me', JSON.stringify(user));
      } catch {
        /* ignore */
      }
      start();
    },
  });
}

// Batch L2: for learners, bring in saved preferences, send anything kept offline, and start class reminders.
let stopReminderRuntime = null;
async function startLearnerServices() {
  stopReminderRuntime?.();
  const [{ syncLearnerPrefs }, { startReminders }, { flushOutbox }, { startShortcuts }] = await Promise.all([
    import('./learn/prefs-sync.js'),
    import('./learn/reminder-runtime.js'),
    import('./learn/common.js'),
    import('./learn/shortcuts-runtime.js'),
  ]);
  await syncLearnerPrefs();
  const stopReminders = startReminders();
  const stopKeys = startShortcuts();
  stopReminderRuntime = () => {
    stopReminders();
    stopKeys();
  };
  flushOutbox().catch(() => {});
}

// Passive background modules (error reporting, version watch, web vitals, performance and accessibility telemetry).
// They never draw over the page except the "new version" bar, and each one fails quietly.
const BACKGROUND = [
  'b7-101-error-reporter',
  'b7-102-web-vitals',
  'b7-103-version-watch',
  'b9-133-perf',
  'b9-134-a11y',
  'b8-115-rtt-badge',
  'b8-121-bandwidth',
  'b8-120-webrtc-test',
  'b7-104-ws-transport',
];
let backgroundStarted = false;
function startBackground() {
  if (backgroundStarted) return;
  backgroundStarted = true;
  for (const name of BACKGROUND) import(`/js/live/${name}.js`).then(m => m.default({ api })).catch(() => {});
}

async function start() {
  startBackground();
  clear(root);
  removeShortcuts?.();
  removeShortcuts = installShortcuts(() => openPalette(me));
  shell = buildShell(me, {
    onSignedOut: () => {
      stopReminderRuntime?.();
      stopReminderRuntime = null;
      me = null;
      showLogin();
    },
  });
  root.append(h('a', { class: 'skip-link', href: '#main' }, 'Skip to content'), shell.root);
  if (me.role === 'student') startLearnerServices();
  router = await startRouter({
    outlet: shell.outlet,
    getUser: () => me,
    onRoute: ({ path }) => shell.setActive(path),
    notFound: async (outlet, path, err) => {
      outlet.append(
        empty({
          icon: err ? 'alert' : 'search',
          title: err ? 'This page did not load' : 'We could not find that page',
          text: err ? err.plain || err.message : `Nothing lives at ${path}.`,
          action: h('a', { class: 'btn btn-primary', href: '#/' }, 'Go to home'),
        }),
      );
    },
    forbidden: async outlet => {
      outlet.append(
        empty({
          icon: 'lock',
          title: 'This page is for other roles',
          text: 'Your role does not include this page. If you think it should, ask your administrator.',
          action: h('a', { class: 'btn btn-primary', href: '#/' }, 'Go to home'),
        }),
      );
    },
  });
}

onAuthLost(() => {
  api.setToken(null);
  me = null;
  showLogin('Your sign-in ended. Sign in again to carry on.');
});
window.addEventListener('online', () => {
  app.set({ online: true });
  toast('You are back online.', { tone: 'success' });
});
window.addEventListener('offline', () => {
  app.set({ online: false });
  toast('You are offline. We will keep trying.', { tone: 'error', ms: 8000 });
});

async function boot() {
  await embedInit().catch(() => {});
  if (api.token) {
    try {
      me = await loadMe();
    } catch (e) {
      if (e.status) api.setToken(null);
      else me = cachedMe();
    }
  }
  if (me) start();
  else showLogin();
}
boot();
