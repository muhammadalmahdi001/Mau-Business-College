// NETLAB entry point: sign-in, application shell, hash router. Screens live in their own modules.
import {
  $,
  h,
  mount,
  session,
  PORTAL,
  connectSocket,
  route,
  resolveRoute,
  icon,
  signOut,
  callout,
  get,
  isStaff,
  field,
  describeError,
} from "./kit.js";
import { homePage, labsPage, labDetailPage, templatesPage, projectsPage } from "./pages-home.js";
import { workspacePage } from "./workspace.js";
import { examsPage, examAttemptPage, practicePage, toolsPage } from "./pages-learn.js";
import {
  trainerOverviewPage,
  learnersPage,
  authoringPage,
  auditPage,
  examAdminPage,
  baselinePage,
} from "./pages-trainer.js";
import { progressPage } from "./pages-progress.js";
import { referencePage } from "./reference.js";
import { installPalette, show as showPalette } from "./palette.js";
import { installHelp, showHelp } from "./help-dialog.js";

const root = $("#root");
let cleanup = null;

function decodeToken(token) {
  try {
    const payload = token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(decodeURIComponent(escape(atob(payload))));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- sign-in
function loginScreen(message) {
  const input = field("Access token", {
    type: "password",
    placeholder: "Paste your VTL access token",
  });
  const err = h("div", { class: "bad small", style: { minHeight: "18px" } }, message || "");
  const go = async () => {
    const token = input.get().trim();
    const claims = decodeToken(token);
    if (!claims) {
      err.textContent = "That does not look like a VTL token.";
      return;
    }
    session.token = token;
    try {
      await get("/catalogue");
    } catch (e) {
      session.token = "";
      err.textContent =
        e.status === 401
          ? "The lab service rejected this token. It may have expired."
          : describeError(e);
      return;
    }
    localStorage.setItem("netlab_token", token);
    location.reload();
  };
  input.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") go();
  });
  mount(
    root,
    mauLogin(
      "Welcome back",
      "NETLAB: build networks, break them, and fix them. Every ping, route and packet capture is computed by the simulator, not scripted.",
      h(
        "div",
        { class: "stack" },
        input.node,
        err,
        h("button", { class: "mau-btn block", type: "button", onclick: go }, "Connect"),
        h(
          "p",
          { class: "fine" },
          "The token stays in this browser and is sent only to the lab service. If you sign in on the ",
          h("a", { href: PORTAL }, "VTL portal"),
          " first, this page signs you in automatically.",
        ),
      ),
    ),
  );
  root.hidden = false;
  $("#boot").hidden = true;
}

// ---------------------------------------------------------------- shell
const NAV = [
  [
    "Learn",
    [
      ["/", "Dashboard", "home"],
      ["/labs", "Lab library", "labs"],
      ["/projects", "My projects", "projects"],
      ["/templates", "Start from a template", "router"],
      ["/progress", "Your progress", "practice"],
      ["/practice", "Subnetting practice", "practice"],
      ["/exams", "Exams", "exam"],
      ["/tools", "Calculators", "tools"],
      ["/reference", "Reference", "audit"],
    ],
  ],
  [
    "Teach",
    [
      ["/trainer", "Overview", "trainer", true],
      ["/trainer/learners", "Learners", "trainer", true],
      ["/trainer/authoring", "Scenario authoring", "author", true],
      ["/trainer/baseline", "Compliance baseline", "audit", true],
      ["/trainer/exams", "Exam admin", "exam", true],
      ["/trainer/audit", "Audit log", "audit", true],
    ],
  ],
];

// ---- MAU portal look: shared builders (sidebar groups, header, split sign-in) -----------------------------------
const MAUW = () => window.MAU;
function mauGroups(NAV, markIcon) {
  return NAV.flatMap(([group, items]) => {
    const visible = items.filter((i) => !i[3] || isStaff());
    if (!visible.length) return [];
    return [
      h(
        "details",
        { class: "mau-group", open: true },
        h(
          "summary",
          null,
          h("span", { class: "gi" }, icon(visible[0][2])),
          h("span", { class: "gl" }, group),
          h("span", { class: "gc" }, String(visible.length)),
          h("span", { class: "gv" }, "\u203A"),
        ),
        h(
          "ul",
          null,
          visible.map(([path, label]) =>
            h("li", null, h("a", { class: "nav", href: `#${path}`, dataset: { path } }, label)),
          ),
        ),
      ),
    ];
  });
}
function mauShell({ role, NAV, stage, connEl }) {
  const M = MAUW();
  const logo = () =>
    h("img", {
      class: "mau-logo",
      src: M ? M.logo : "mau-logo.png",
      alt: "MAU Business College logo",
    });
  const menuQ = h("input", {
    type: "search",
    placeholder: "Search menu...",
    autocomplete: "off",
    "aria-label": "Search menu",
  });
  const menu = h("nav", { class: "mau-menu", id: "mainnav", "aria-label": "Main" }, mauGroups(NAV));
  menuQ.addEventListener("input", () => {
    const q = menuQ.value.trim().toLowerCase();
    for (const d of menu.querySelectorAll("details")) {
      let any = false;
      for (const li of d.querySelectorAll("li")) {
        const m = !q || li.textContent.toLowerCase().includes(q);
        li.hidden = !m;
        if (m) any = true;
      }
      d.hidden = !!q && !any;
      if (q && any) d.open = true;
    }
  });
  const name = session.me?.name || session.me?.id || "User";
  const side = h(
    "aside",
    { class: "rail mau-side", "aria-label": "Sidebar" },
    h(
      "div",
      { class: "mau-side-brand" },
      h("a", { href: "#/" }, logo()),
      h("p", { class: "mau-side-name" }, "MAU Business College"),
      h("p", { class: "mau-side-role" }, role),
      h(
        "button",
        {
          type: "button",
          class: "mau-iconbtn mau-side-close",
          "data-mau": "close-nav",
          "aria-label": "Close menu",
        },
        "\u00D7",
      ),
    ),
    h(
      "div",
      { class: "mau-menu-search" },
      h("label", null, h("span", { class: "ms" }, "\u2315"), menuQ),
    ),
    menu,
    h(
      "div",
      { class: "mau-side-foot" },
      h("a", { href: PORTAL }, "\u2190 Back to MAU portal"),
      h("div", null, connEl),
      h(
        "button",
        { type: "button", class: "mau-textbtn sm", onclick: showPalette },
        "Search  (Ctrl K)",
      ),
      " ",
      h(
        "button",
        {
          type: "button",
          class: "mau-textbtn sm",
          onclick: () => (typeof showHelp === "function" ? showHelp() : null),
        },
        "Help  (?)",
      ),
    ),
  );
  const crumbP = h("span", { class: "p", id: "mau-crumb-page" }, "");
  const searchBtn = h(
    "button",
    { type: "button", onclick: showPalette },
    "Search programmes, library, students",
  );
  const head = h(
    "header",
    { class: "mau-head" },
    h(
      "button",
      {
        type: "button",
        class: "mau-iconbtn mau-burger",
        "data-mau": "open-nav",
        "aria-label": "Open menu",
      },
      "\u2630",
    ),
    h(
      "p",
      { class: "mau-crumb", "aria-label": "Breadcrumb" },
      h("span", { class: "g" }, role),
      h("span", { class: "sep" }, "\u203A"),
      crumbP,
    ),
    h("span", { class: "mau-spacer" }),
    h("div", { class: "mau-hsearch" }, searchBtn),
    h(
      "button",
      {
        type: "button",
        class: "mau-iconbtn",
        "data-mau": "theme",
        "aria-label": "Toggle light and dark mode",
        title: "Toggle theme",
      },
      M ? M.themeGlyph() : "\u{1F319}",
    ),
    h("span", { class: "mau-iconbtn mau-bell", "aria-hidden": "true" }, "\u{1F514}"),
    h(
      "span",
      { class: "mau-user" },
      h("span", { class: "mau-avatar" }, M ? M.initials(name) : "U"),
      h("span", { class: "mau-uname" }, name),
    ),
    h("button", { type: "button", class: "mau-textbtn", onclick: signOut }, "Sign out"),
  );
  const app = h(
    "div",
    { class: "shell mau-app" },
    side,
    h("button", {
      type: "button",
      class: "mau-backdrop",
      "data-mau": "close-nav",
      "aria-label": "Close menu",
    }),
    h("div", { class: "mau-col" }, head, stage),
  );
  if (M) M.bindShell(app);
  return app;
}
function mauLogin(title, lead, form) {
  const M = MAUW(),
    pu = (M ? M.portalUrl : "/").replace(/\/$/, "");
  const lnk = (p, t, c) => h("a", { href: pu + p, class: c }, t);
  return h(
    "div",
    { class: "login mau-login-wrap" },
    h(
      "div",
      { class: "mau-strip" },
      h(
        "div",
        null,
        h("span", null, "Admissions: admissions@mau.ac.ke \u00B7 +254 700 000 000"),
        h(
          "span",
          null,
          lnk("/verify", "Verify a certificate"),
          lnk("/login", "Student & staff sign in"),
        ),
      ),
    ),
    h(
      "header",
      { class: "mau-pub" },
      h(
        "div",
        null,
        h(
          "a",
          { class: "mau-brandlink", href: pu + "/" },
          h("img", {
            class: "mau-logo",
            src: M ? M.logo : "mau-logo.png",
            alt: "MAU Business College logo",
          }),
          h("span", { class: "mau-brandname" }, "MAU Business College"),
        ),
        h(
          "nav",
          { "aria-label": "Main" },
          lnk("/programmes", "Programmes"),
          lnk("/how-to-apply", "How to apply"),
          lnk("/about", "About us"),
          lnk("/accreditation", "Accreditation"),
          lnk("/faqs", "FAQs"),
        ),
        h(
          "div",
          { class: "acts" },
          lnk("/login", "Sign in"),
          lnk("/apply", "Apply now", "mau-btn"),
        ),
      ),
    ),
    h(
      "main",
      { class: "mau-login" },
      h(
        "section",
        { class: "mau-login-photo", "aria-hidden": "true" },
        h(
          "div",
          null,
          h("p", null, "Pick up where you left off."),
          h("p", null, "Your practical labs, simulations and evidence are all in your account."),
        ),
      ),
      h(
        "section",
        { class: "mau-login-pane" },
        h(
          "div",
          { class: "mau-login-card" },
          h("img", {
            class: "mau-logo",
            src: M ? M.logo : "mau-logo.png",
            alt: "MAU Business College logo",
          }),
          h("div", { class: "mau-kicker" }, "Student & staff sign in"),
          h("h1", { class: "mau-h1" }, title),
          h("p", { class: "muted" }, lead),
          form,
        ),
      ),
    ),
  );
}

function buildShell() {
  const stage = h("main", { class: "stage mau-main", id: "stage" });
  const connEl = h("span", { class: "conn", id: "conn" }, h("i"), h("span", null, "connecting"));
  mount(root, mauShell({ role: "Network Lab", NAV, stage, connEl }));
  root.hidden = false;
  $("#boot").hidden = true;
  return stage;
}

function markNav(path) {
  const MA = document.getElementById("mau-crumb-page");
  if (MA) MA.textContent = "";
  for (const a of document.querySelectorAll(".rail a.nav")) {
    const p = a.dataset.path;
    a.classList.toggle(
      "on",
      p === path ||
        (p !== "/" && path.startsWith(`${p}/`)) ||
        (p === "/projects" && path.startsWith("/project/")),
    );
  }
  const cur = document.querySelector(".rail a.nav.on");
  if (cur) {
    const d = cur.closest("details");
    if (d) d.open = true;
    if (MA) MA.textContent = cur.textContent;
  }
}

async function render(stage) {
  if (cleanup) {
    try {
      cleanup();
    } catch {
      /* ignore */
    }
    cleanup = null;
  }
  const match = resolveRoute(location.hash);
  if (!match) {
    mount(
      stage,
      h(
        "div",
        { class: "page" },
        callout(
          "warn",
          "There is no screen at this address.",
          " ",
          h("a", { href: "#/" }, "Back to the dashboard"),
        ),
      ),
    );
    return;
  }
  markNav(match.path);
  mount(stage, h("div", { class: "page" }, h("p", { class: "muted" }, "Loading…")));
  try {
    const result = await match.handler({ ...match.params, query: match.query });
    if (result?.node) {
      mount(stage, result.node);
      cleanup = result.cleanup || null;
    } else if (result instanceof Node) mount(stage, result);
  } catch (e) {
    mount(
      stage,
      h(
        "div",
        { class: "page" },
        callout("bad", h("b", null, "This screen failed to load. "), describeError(e)),
      ),
    );
  }
}

route("/", homePage);
route("/labs", labsPage);
route("/labs/:id", labDetailPage);
route("/templates", templatesPage);
route("/projects", projectsPage);
route("/project/:id", workspacePage);
route("/progress", progressPage);
route("/reference", referencePage);
route("/practice", practicePage);
route("/exams", examsPage);
route("/exams/:id", examAttemptPage);
route("/tools", toolsPage);
route("/trainer", trainerOverviewPage);
route("/trainer/learners", learnersPage);
route("/trainer/authoring", authoringPage);
route("/trainer/authoring/:id", authoringPage);
route("/trainer/baseline", baselinePage);
route("/trainer/exams", examAdminPage);
route("/trainer/audit", auditPage);

function setConnection(on) {
  const c = $("#conn");
  if (!c) return;
  c.classList.toggle("on", on);
  c.lastChild.textContent = on ? "live" : "reconnecting";
}

async function start() {
  if (!session.token) {
    loginScreen();
    return;
  }
  const claims = decodeToken(session.token);
  if (!claims || (claims.exp && claims.exp * 1000 < Date.now())) {
    session.token = "";
    localStorage.removeItem("netlab_token");
    loginScreen("Your session expired. Paste a fresh token.");
    return;
  }
  session.me = { id: claims.id, name: claims.name, role: claims.role };
  const stage = buildShell();
  installPalette();
  installHelp();
  connectSocket(setConnection);
  window.addEventListener("hashchange", () => render(stage));
  render(stage);
}

start();
