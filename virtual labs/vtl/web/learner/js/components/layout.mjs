// The application shell: sidebar, topbar (search, timer, bell, theme, user menu), mobile bottom nav.
import { h, clear } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { app } from "../lib/store.mjs";
import { initials, clock } from "../lib/format.mjs";
import {
  timer,
  elapsedSeconds,
  start as startTimer,
  pause as pauseTimer,
  stop as stopTimer,
} from "../lib/timer.mjs";
import { applyPrefs, currentTheme } from "../lib/theme.mjs";
import { api } from "../lib/api.mjs";
import { onRoute } from "../lib/router.mjs";
import { ok as toastOk } from "../lib/toast.mjs";
import { t } from "../lib/i18n.mjs";

const TRAINER_SECTION = {
  section: () => "Trainer",
  items: [
    { id: "trainerTasks", href: "#/trainer/tasks", label: () => "Task manager", icon: "clipboard" },
    { id: "trainerHelp", href: "#/trainer/help", label: () => "Help queue", icon: "inbox" },
  ],
};

export const NAV = [
  {
    section: () => t("nav.learn"),
    items: [
      { id: "dashboard", href: "#/", label: () => t("nav.dashboard"), icon: "home" },
      { id: "labs", href: "#/labs", label: () => t("nav.labs"), icon: "flask" },
      { id: "tracks", href: "#/tracks", label: () => t("nav.tracks"), icon: "route" },
      {
        id: "tasks",
        href: "#/tasks",
        label: () => t("nav.tasks"),
        icon: "clipboard",
        badge: "tasksOpen",
      },
      {
        id: "review",
        href: "#/review",
        label: () => t("nav.review"),
        icon: "brain",
        badge: "dueReviews",
      },
      { id: "quizzes", href: "#/quizzes", label: () => t("nav.quizzes"), icon: "help" },
      { id: "reference", href: "#/reference", label: () => t("nav.reference"), icon: "file" },
      { id: "glossary", href: "#/glossary", label: () => t("nav.glossary"), icon: "bookmark" },
      { id: "terminal", href: "#/terminal", label: () => t("nav.terminal"), icon: "terminal" },
      // The two lab consoles are separate pages on the same origin; relative links keep them working under VTL_BASE_PATH.
      { id: "netlabUi", href: "../netlab/ui/", label: () => "Network lab console", icon: "globe" },
      { id: "ailabUi", href: "../ailab/ui/", label: () => "AI lab console", icon: "brain" },
    ],
  },
  {
    section: () => t("nav.mywork"),
    items: [
      { id: "journal", href: "#/journal", label: () => t("nav.journal"), icon: "book" },
      { id: "history", href: "#/history", label: () => t("nav.history"), icon: "history" },
      { id: "portfolio", href: "#/portfolio", label: () => t("nav.portfolio"), icon: "folder" },
      { id: "snapshots", href: "#/snapshots", label: () => t("nav.snapshots"), icon: "bookmark" },
      {
        id: "collections",
        href: "#/collections",
        label: () => t("nav.collections"),
        icon: "layers",
      },
      {
        id: "helpRequests",
        href: "#/help-requests",
        label: () => t("nav.helpRequests"),
        icon: "inbox",
      },
      { id: "planner", href: "#/planner", label: () => t("nav.planner"), icon: "calendar" },
    ],
  },
  {
    section: () => t("nav.progress"),
    items: [
      {
        id: "achievements",
        href: "#/achievements",
        label: () => t("nav.achievements"),
        icon: "trophy",
      },
      { id: "streak", href: "#/streak", label: () => t("nav.streak"), icon: "flame" },
      { id: "skills", href: "#/skills", label: () => t("nav.skills"), icon: "target" },
      { id: "insights", href: "#/insights", label: () => t("nav.insights"), icon: "bar-chart" },
      { id: "transcript", href: "#/summary", label: () => t("nav.summary"), icon: "printer" },
    ],
  },
  {
    section: () => t("nav.account"),
    items: [
      { id: "search", href: "#/search", label: () => t("nav.search"), icon: "search" },
      { id: "inbox", href: "#/inbox", label: () => t("nav.inbox"), icon: "bell", badge: "unread" },
      { id: "settings", href: "#/settings", label: () => t("nav.settings"), icon: "settings" },
      { id: "help", href: "#/help", label: () => t("nav.help"), icon: "help" },
    ],
  },
];

const BOTTOM = ["dashboard", "labs", "tasks", "review", "inbox"];
const ROUTE_TO_NAV = {
  dashboard: "dashboard",
  labs: "labs",
  lab: "labs",
  feature: "labs",
  tracks: "tracks",
  track: "tracks",
  tasks: "tasks",
  task: "tasks",
  review: "review",
  journal: "journal",
  history: "history",
  portfolio: "portfolio",
  planner: "planner",
  achievements: "achievements",
  insights: "insights",
  quizzes: "quizzes",
  quiz: "quizzes",
  glossary: "glossary",
  skills: "skills",
  transcript: "transcript",
  terminal: "terminal",
  reference: "reference",
  snapshots: "snapshots",
  collections: "collections",
  streak: "streak",
  qhistory: "quizzes",
  trainertasks: "trainerTasks",
  trainertask: "trainerTasks",
  trainerhelp: "trainerHelp",
  helprequests: "helpRequests",
  helprequest: "helpRequests",
  search: "search",
  inbox: "inbox",
  settings: "settings",
  help: "help",
};

/** Sections shown for a role: trainers and admins also get the Trainer section. */
export const navFor = (role) =>
  ["trainer", "admin"].includes(role) ? [...NAV.slice(0, 3), TRAINER_SECTION, NAV[3]] : NAV;

export function buildShell({ onSignOut, openPalette, startTour }) {
  const badgeEls = new Map();
  const navLinks = new Map();

  const navItem = (it) => {
    const a = h(
      "a",
      { href: it.href, dataset: { nav: it.id } },
      icon(it.icon),
      h("span", null, it.label()),
    );
    navLinks.set(it.id, a);
    if (it.badge) {
      const b = h("span", { class: "count", hidden: true });
      badgeEls.set(it.badge, [...(badgeEls.get(it.badge) || []), b]);
      a.append(b);
    }
    return a;
  };

  const M = window.MAU;
  const GICON = ["home", "book", "check-circle", "user", "settings"];
  const groupEl = (sec, i) => {
    const items = sec.items.map(navItem);
    return h(
      "details",
      { class: "mau-group", open: true, dataset: { grp: String(i) } },
      h(
        "summary",
        null,
        h("span", { class: "gi" }, icon(GICON[i % GICON.length], { size: 16 })),
        h("span", { class: "gl" }, sec.section()),
        h("span", { class: "gc" }, String(items.length)),
        h("span", { class: "gv" }, icon("chevron-right", { size: 14 })),
      ),
      h("div", { class: "mau-group-links" }, items),
    );
  };
  const brand = h(
    "div",
    { class: "mau-side-brand" },
    h(
      "a",
      { href: "#/", "aria-label": "MAU Business College home" },
      h("img", {
        class: "mau-logo",
        src: M ? M.logo : "mau-logo.png",
        alt: "MAU Business College logo",
      }),
    ),
    h("p", { class: "mau-side-name" }, "MAU Business College"),
    h("p", { class: "mau-side-role" }, "Technology Lab"),
  );
  const menuQ = h("input", {
    type: "search",
    placeholder: "Search menu...",
    autocomplete: "off",
    "aria-label": "Search menu",
  });
  const menuSearch = h(
    "div",
    { class: "mau-menu-search" },
    h("label", null, icon("search", { size: 16 }), menuQ),
  );
  const nav = h(
    "nav",
    { class: "nav mau-menu", id: "mainnav" },
    navFor(app.get().user?.role).map(groupEl),
  );
  menuQ.addEventListener("input", () => {
    const q = menuQ.value.trim().toLowerCase();
    for (const d of nav.querySelectorAll("details")) {
      let any = false;
      for (const a of d.querySelectorAll("a")) {
        const m = !q || a.textContent.toLowerCase().includes(q);
        a.hidden = !m;
        if (m) any = true;
      }
      d.hidden = !!q && !any;
      if (q && any) d.open = true;
    }
  });
  const sidebar = h(
    "aside",
    { class: "sidebar mau-side", id: "sidebar", "aria-label": "Main navigation" },
    brand,
    menuSearch,
    nav,
    h(
      "div",
      { class: "sidebar-foot mau-side-foot" },
      h("a", { href: M ? M.portalUrl : "/", id: "backPortal" }, "\u2190 Back to MAU portal"),
      h(
        "p",
        { class: "small mut mt-2" },
        "Practice only. Official results stay with the college portal.",
      ),
    ),
  );

  // study timer
  const timeLabel = h("span", null, "00:00");
  const toggle = h(
    "button",
    {
      class: "btn sm icon ghost",
      "aria-label": "Start study timer",
      onClick: () => (timer.get().running ? pauseTimer() : startTimer()),
    },
    icon("play", { size: 14 }),
  );
  const stopBtn = h(
    "button",
    {
      class: "btn sm icon ghost",
      "aria-label": "Stop timer and save study time",
      hidden: true,
      onClick: async () => {
        const n = await stopTimer();
        if (n >= 5)
          toastOk(
            "Study time saved",
            `${Math.max(1, Math.round(n / 60))} minute(s) added to today.`,
          );
      },
    },
    icon("stop", { size: 14 }),
  );
  const pill = h(
    "div",
    { class: "timer-pill", title: "Study timer" },
    icon("clock", { size: 14 }),
    timeLabel,
    toggle,
    stopBtn,
  );
  const tick = () => {
    const t = timer.get();
    const secs = elapsedSeconds();
    timeLabel.textContent = clock(secs);
    pill.classList.toggle("running", t.running);
    toggle.replaceChildren(icon(t.running ? "pause" : "play", { size: 14 }));
    toggle.setAttribute("aria-label", t.running ? "Pause study timer" : "Start study timer");
    stopBtn.hidden = secs < 5 && !t.running;
  };
  timer.subscribe(tick);
  const tickId = setInterval(tick, 1000);
  tick();

  const bell = h(
    "a",
    { class: "btn ghost icon rel", href: "#/inbox", "aria-label": "Inbox" },
    icon("bell"),
  );
  const bellDot = h("span", { class: "notif-dot", hidden: true });
  bell.append(bellDot);

  const glyph = () => (window.MAU ? window.MAU.themeGlyph() : "\u{1F319}");
  const themeBtn = h(
    "button",
    {
      class: "btn ghost icon mau-theme",
      "aria-label": "Toggle dark mode",
      title: "Toggle theme",
      onClick: async () => {
        const next = currentTheme() === "dark" ? "light" : "dark";
        if (window.MAU) window.MAU.setTheme(next);
        applyPrefs({ theme: next });
        themeBtn.textContent = glyph();
        try {
          const r = await api.saveProfile({ theme: next });
          app.set({ profile: r.profile });
        } catch {
          /* preference still applied locally */
        }
      },
    },
    glyph(),
  );

  const userMenuHost = h("div", { class: "menu-host" });
  const renderUser = (user) => {
    clear(userMenuHost);
    if (!user) return;
    const name = app.get().profile?.displayName || user.name;
    let menu = null;
    const close = () => {
      menu?.remove();
      menu = null;
      document.removeEventListener("click", outside, true);
    };
    const outside = (e) => {
      if (menu && !userMenuHost.contains(e.target)) close();
    };
    const btn = h(
      "button",
      {
        class: "btn ghost",
        "aria-haspopup": "menu",
        "aria-expanded": "false",
        onClick: () => {
          if (menu) {
            close();
            btn.setAttribute("aria-expanded", "false");
            return;
          }
          btn.setAttribute("aria-expanded", "true");
          menu = h(
            "div",
            { class: "menu", role: "menu" },
            h(
              "div",
              { class: "small mut", style: { padding: "6px 10px" } },
              `Signed in as ${user.id} (${user.role})`,
            ),
            h(
              "a",
              { href: "#/settings", role: "menuitem", onClick: close },
              icon("settings"),
              "Settings",
            ),
            h(
              "a",
              { href: "#/help", role: "menuitem", onClick: close },
              icon("keyboard"),
              "Keyboard shortcuts",
            ),
            h(
              "button",
              {
                role: "menuitem",
                onClick: () => {
                  close();
                  startTour();
                },
              },
              icon("compass"),
              "Take the tour",
            ),
            h("div", { class: "sep" }),
            h(
              "button",
              {
                role: "menuitem",
                onClick: () => {
                  close();
                  onSignOut();
                },
              },
              icon("logout"),
              t("common.signOut"),
            ),
          );
          userMenuHost.append(menu);
          setTimeout(() => document.addEventListener("click", outside, true), 0);
        },
      },
      h("span", { class: "avatar" }, initials(name)),
      h("span", { class: "hidden-sm" }, name),
    );
    userMenuHost.append(
      btn,
      h(
        "button",
        { class: "mau-textbtn", type: "button", onClick: onSignOut },
        t("common.signOut"),
      ),
    );
  };
  app.select((s2) => s2.user, renderUser);
  app.select(
    (s2) => s2.profile?.displayName,
    () => renderUser(app.get().user),
  );
  renderUser(app.get().user);

  const menuBtn = h(
    "button",
    {
      class: "btn ghost icon menu-btn",
      "aria-label": "Open navigation",
      "aria-controls": "sidebar",
      onClick: () =>
        root.setAttribute("data-nav", root.getAttribute("data-nav") === "open" ? "" : "open"),
    },
    icon("menu"),
  );
  const search = h(
    "button",
    {
      class: "search-trigger",
      "aria-label": "Search features, pages and actions",
      onClick: openPalette,
    },
    h("span", null, "Search programmes, library, students"),
    h("kbd", null, "Ctrl K"),
  );
  const crumbG = h("span", { class: "g" }, "Technology Lab"),
    crumbP = h("span", { class: "p" }, "");
  const crumb = h(
    "p",
    { class: "mau-crumb", "aria-label": "Breadcrumb" },
    crumbG,
    h("span", { class: "sep" }, "\u203A"),
    crumbP,
  );
  const topbar = h(
    "header",
    { class: "topbar mau-head" },
    menuBtn,
    crumb,
    search,
    h("div", { class: "topbar-actions" }, pill, themeBtn, bell, userMenuHost),
  );
  const outlet = h("main", { class: "main", id: "main", "aria-label": "Content" });
  const bottom = h(
    "nav",
    { class: "bottom-nav", "aria-label": "Quick navigation" },
    BOTTOM.map((id) => {
      const it = NAV.flatMap((s2) => s2.items).find((x) => x.id === id);
      return h(
        "a",
        { href: it.href, dataset: { nav: id } },
        icon(it.icon),
        it.label().split(" ")[0],
      );
    }),
  );
  const root = h(
    "div",
    { class: "app", "data-nav": "" },
    sidebar,
    topbar,
    outlet,
    h("div", { class: "backdrop-nav", onClick: () => root.setAttribute("data-nav", "") }),
    bottom,
  );

  const setBadges = () => {
    const s2 = app.get();
    const vals = { unread: s2.unread, dueReviews: s2.dueReviews, tasksOpen: s2.tasksOpen || 0 };
    for (const [k, els] of badgeEls)
      for (const el of els) {
        el.hidden = !vals[k];
        el.textContent = vals[k] > 99 ? "99+" : String(vals[k] || "");
      }
    bellDot.hidden = !s2.unread;
    bellDot.textContent = s2.unread > 9 ? "9+" : String(s2.unread || "");
  };
  app.subscribe(setBadges);
  setBadges();

  const stop = onRoute((r) => {
    const id = ROUTE_TO_NAV[r.name];
    root.setAttribute("data-nav", "");
    for (const a of root.querySelectorAll("[data-nav]")) {
      if (a.dataset.nav === id) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    const cur = root.querySelector('.nav a[aria-current="page"]');
    if (cur) {
      const d = cur.closest("details");
      if (d) {
        d.open = true;
        d.dataset.here = "";
      }
      crumbG.textContent = d?.querySelector(".gl")?.textContent || "Technology Lab";
      crumbP.textContent = cur.textContent.replace(/\d+$/, "");
    } else {
      crumbG.textContent = "Technology Lab";
      crumbP.textContent = "";
    }
    for (const d of root.querySelectorAll(".nav details"))
      if (!d.contains(cur)) delete d.dataset.here;
  });

  return {
    root,
    outlet,
    destroy() {
      clearInterval(tickId);
      stop();
    },
  };
}
