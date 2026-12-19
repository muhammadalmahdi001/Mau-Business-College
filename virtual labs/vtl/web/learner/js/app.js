// Application entry point: session, theme, shell, routes, shortcuts, background polling.
import { h, mount } from "./lib/dom.mjs";
import { api, getToken } from "./lib/api.mjs";
import { app } from "./lib/store.mjs";
import { applyPrefs } from "./lib/theme.mjs";
import { consumeSso, currentUser, signOut, watchExpiry } from "./lib/session.mjs";
import { defineRoutes, startRouter, navigate, addGuard } from "./lib/router.mjs";
import { bind, startShortcuts } from "./lib/shortcuts.mjs";
import { warn } from "./lib/toast.mjs";
import { load, save } from "./lib/storage.mjs";
import { drafts } from "./lib/storage.mjs";
import { buildShell } from "./components/layout.mjs";
import { openPalette } from "./components/palette.mjs";
import { startTour } from "./components/tour.mjs";
import { setLang } from "./lib/i18n.mjs";
import { onUnauthorized } from "./lib/api.mjs";
import { net, registerWorker, startOfflineWatch, pending } from "./lib/offline.mjs";
import { toast } from "./lib/toast.mjs";

const root = document.getElementById("root");
let shell = null;
let pollTimer = null;
let shortcutsOn = false;

const ROUTES = [
  { name: "dashboard", pattern: "/", load: () => import("./pages/dashboard.mjs") },
  { name: "labs", pattern: "/labs", load: () => import("./pages/labs.mjs") },
  { name: "lab", pattern: "/labs/:lab", load: () => import("./pages/labs.mjs") },
  { name: "feature", pattern: "/feature/:id", load: () => import("./pages/feature.mjs") },
  { name: "tracks", pattern: "/tracks", load: () => import("./pages/tracks.mjs") },
  { name: "track", pattern: "/tracks/:id", load: () => import("./pages/track.mjs") },
  { name: "tasks", pattern: "/tasks", load: () => import("./pages/tasks.mjs") },
  { name: "task", pattern: "/tasks/:id", load: () => import("./pages/task.mjs") },
  { name: "review", pattern: "/review", load: () => import("./pages/review.mjs") },
  { name: "journal", pattern: "/journal", load: () => import("./pages/journal.mjs") },
  { name: "history", pattern: "/history", load: () => import("./pages/history.mjs") },
  { name: "portfolio", pattern: "/portfolio", load: () => import("./pages/portfolio.mjs") },
  { name: "planner", pattern: "/planner", load: () => import("./pages/planner.mjs") },
  {
    name: "achievements",
    pattern: "/achievements",
    load: () => import("./pages/achievements.mjs"),
  },
  { name: "insights", pattern: "/insights", load: () => import("./pages/insights.mjs") },
  { name: "inbox", pattern: "/inbox", load: () => import("./pages/inbox.mjs") },
  { name: "settings", pattern: "/settings", load: () => import("./pages/settings.mjs") },
  { name: "quizzes", pattern: "/quizzes", load: () => import("./pages/quizzes.mjs") },
  { name: "quiz", pattern: "/quiz/:id", load: () => import("./pages/quiz.mjs") },
  { name: "glossary", pattern: "/glossary", load: () => import("./pages/glossary.mjs") },
  { name: "skills", pattern: "/skills", load: () => import("./pages/skills.mjs") },
  { name: "transcript", pattern: "/summary", load: () => import("./pages/transcript.mjs") },
  { name: "terminal", pattern: "/terminal", load: () => import("./pages/shell.mjs") },
  { name: "labterminal", pattern: "/terminal/labs", load: () => import("./pages/terminal.mjs") },
  {
    name: "helprequests",
    pattern: "/help-requests",
    load: () => import("./pages/help-requests.mjs"),
  },
  {
    name: "helprequest",
    pattern: "/help-requests/:id",
    load: () => import("./pages/help-request.mjs"),
  },
  { name: "search", pattern: "/search", load: () => import("./pages/search.mjs") },
  {
    name: "trainertasks",
    pattern: "/trainer/tasks",
    load: () => import("./pages/trainer-tasks.mjs"),
  },
  {
    name: "trainertask",
    pattern: "/trainer/tasks/:id",
    load: () => import("./pages/trainer-task.mjs"),
  },
  { name: "trainerhelp", pattern: "/trainer/help", load: () => import("./pages/trainer-help.mjs") },
  { name: "collections", pattern: "/collections", load: () => import("./pages/collections.mjs") },
  { name: "streak", pattern: "/streak", load: () => import("./pages/streak.mjs") },
  { name: "qhistory", pattern: "/quiz-history", load: () => import("./pages/quiz-history.mjs") },
  { name: "snapshots", pattern: "/snapshots", load: () => import("./pages/snapshots.mjs") },
  { name: "reference", pattern: "/reference", load: () => import("./pages/reference.mjs") },
  { name: "help", pattern: "/help", load: () => import("./pages/help.mjs") },
];

async function refreshCounters() {
  try {
    const [n, r, t] = await Promise.all([
      api.notifications({ unread: 1, limit: 1 }),
      api.reviews(),
      api.tasks(),
    ]);
    app.set({
      unread: n.unread,
      dueReviews: r.due.length,
      tasksOpen: t.tasks.filter((x) => !["accepted", "submitted"].includes(x.state.status)).length,
    });
  } catch {
    /* counters are cosmetic; the next poll retries */
  }
}
export const refresh = refreshCounters;

async function showLogin() {
  clearInterval(pollTimer);
  shell?.destroy();
  shell = null;
  const mod = await import("./pages/login.mjs");
  mount(root, await mod.render({ onSuccess: boot }));
}

async function boot() {
  const user = currentUser();
  if (!user) return showLogin();
  app.set({ user });
  let profile = null;
  try {
    profile = (await api.profile()).profile;
  } catch (e) {
    if (e.status === 401) return showLogin();
  }
  if (profile) {
    app.set({ profile });
    setLang(profile.lang);
    applyPrefs({
      theme: profile.theme,
      density: profile.density,
      reducedMotion: profile.reducedMotion,
      fontScale: profile.fontScale,
      contrast: profile.contrast,
      font: profile.font,
    });
    save("theme", profile.theme);
    save("lang", profile.lang);
    const tz = new Date().getTimezoneOffset();
    if (profile.tzOffsetMin !== tz)
      api
        .saveProfile({ tzOffsetMin: tz })
        .then((r) => app.set({ profile: r.profile }))
        .catch(() => {});
  }
  drafts.prune();
  shell?.destroy();
  shell = buildShell({
    onSignOut: () => {
      signOut();
      showLogin();
    },
    openPalette: () => openPalette(paletteActions()),
    startTour,
  });
  mount(root, shell.root);
  defineRoutes(ROUTES, { container: shell.outlet, fallback: await import("./pages/notfound.mjs") });
  if (!shortcutsOn) {
    installShortcuts();
    shortcutsOn = true;
  }
  if (!window.location.hash || window.location.hash === "#")
    window.history.replaceState(null, "", "#/");
  await startRouter();
  refreshCounters();
  pollTimer = setInterval(refreshCounters, 60000);
  watchExpiry(
    (min) =>
      warn(
        "Your session ends soon",
        `You will be signed out in about ${min} minute(s). Save your work.`,
      ),
    () => showLogin(),
  );
  if (profile && !profile.welcomed) setTimeout(startTour, 800);
  watchNetwork();
}

let netBound = false;
function watchNetwork() {
  if (netBound) return;
  netBound = true;
  const bar = h("div", { class: "offline-bar", role: "status", hidden: true });
  shell.outlet.before(bar);
  const draw = () => {
    const s2 = net.get();
    bar.hidden = s2.online && !s2.replaying;
    bar.classList.toggle("syncing", s2.online && s2.replaying);
    bar.textContent = !s2.online
      ? `You are offline. Browsing cached pages works; ${s2.queued ? `${s2.queued} change(s) will sync when you reconnect.` : "changes that need the server will wait for you."}`
      : "Back online. Syncing your changes…";
  };
  net.subscribe(draw);
  draw();
  startOfflineWatch((online, sent) => {
    if (online && sent)
      toast({ title: "Synced", body: `${sent} offline change(s) saved.`, kind: "ok" });
  });
  registerWorker(() =>
    toast({
      title: "A new version is ready",
      body: "Reload to use it.",
      kind: "info",
      timeout: 0,
      action: { label: "Reload", onClick: () => window.location.reload() },
    }),
  );
}

function paletteActions() {
  return [
    {
      label: "Toggle dark mode",
      iconName: "moon",
      run: () => document.querySelector('[aria-label="Toggle dark mode"]')?.click(),
    },
    {
      label: "Start or pause study timer",
      iconName: "clock",
      run: () => document.querySelector(".timer-pill .btn")?.click(),
    },
    { label: "Take the tour", iconName: "compass", run: startTour },
    {
      label: "Sign out",
      iconName: "logout",
      run: () => {
        signOut();
        showLogin();
      },
    },
  ];
}

function installShortcuts() {
  startShortcuts();
  bind("mod+k", "Open the command palette", () => openPalette(paletteActions()), {
    allowTyping: true,
  });
  bind("/", "Open the command palette", () => openPalette(paletteActions()));
  bind("?", "Show keyboard shortcuts", () => navigate("/help"));
  const go = (keys, label, path) =>
    bind(keys, `Go to ${label}`, () => navigate(path), { group: "Navigation" });
  go("g d", "Dashboard", "/");
  go("g l", "Labs", "/labs");
  go("g t", "Tracks", "/tracks");
  go("g k", "Tasks", "/tasks");
  go("g r", "Spaced review", "/review");
  go("g j", "Journal", "/journal");
  go("g h", "Run history", "/history");
  go("g p", "Portfolio", "/portfolio");
  go("g q", "Quizzes", "/quizzes");
  go("g f", "Reference sheets", "/reference");
  go("g e", "Glossary", "/glossary");
  go("g x", "Lab terminal", "/terminal");
  go("g m", "Skills map", "/skills");
  go("g s", "Settings", "/settings");
  go("g i", "Inbox", "/inbox");
}

onUnauthorized(() => {
  if (shell) showLogin();
});
addGuard(({ path }) => (path === "/login" ? "/" : null));
setLang(load("lang", "en"));
applyPrefs({ theme: load("theme", "system") });

(async () => {
  try {
    await consumeSso();
  } catch (e) {
    console.warn("SSO exchange failed", e);
  }
  await boot();
})().catch((e) => {
  console.error(e);
  mount(
    root,
    h(
      "div",
      { class: "page narrow" },
      h(
        "div",
        { class: "callout bad" },
        h("strong", null, "The lab could not start"),
        h("p", null, e.message),
        h("button", { class: "btn", onClick: () => window.location.reload() }, "Reload"),
      ),
    ),
  );
});
