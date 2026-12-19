import * as api from "./api.js";
import { html } from "./html.js";
import { match, buildHash } from "./router.js";
import { ROUTES } from "./routes.js";
import { createSession } from "./session.js";
import { mainNav, companyTabs, companySwitcher, switchHash } from "./layout.js";
import { errorView } from "./components.js";
import { notFound } from "./view-home.js";
import { label } from "./format.js";
import { announce } from "./dom.js";
import { t, initLang, setLang, getLang, LANGS } from "./i18n.js";
import { installShortcuts } from "./shortcuts.js";
import { remember, recall, readOnly, forget, isNetworkFailure } from "./offline.js";
import { raw } from "./html.js";
import { oidcReturn } from "./helpers52.js";

initLang(); // FE-FND-25: saved choice, else the device language, else English
const session = createSession(api);
// Batch 52: the identity provider sends the person back to the Lab's address with ?code=…&state=… before the #. Hand it to the callback screen and clean the address.
try {
  const back = oidcReturn(location.search);
  if (back) {
    history.replaceState(null, "", location.pathname);
    location.hash = "#/auth/callback?" + new URLSearchParams(back).toString();
  }
} catch {
  /* no history API: the person signs in again */
}
const $ = (id) => document.getElementById(id);
if (window.MAU) {
  $("theme-btn").textContent = window.MAU.themeGlyph();
  window.MAU.bindShell(document.body);
  window.MAU.bindMenuSearch($("menu-q"), $("mainnav"));
  window.MAU.bindHeadSearch($("head-q"), $("mainnav"));
  $("back-portal").setAttribute("href", window.MAU.portalUrl);
}
const store = (() => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
})(); // FE-FND-26: session-only copies of screens

// The few fixed strings in index.html, translated whenever the language changes.
function translateShell() {
  document.querySelector(".skip").textContent = t("Skip to content");
  $("menu-btn").setAttribute("aria-label", t("Menu"));
  $("offline").textContent = t("You are offline. Changes can't be saved until you reconnect.");
  const ib = $("install-btn");
  if (ib) ib.textContent = t("Install the Lab on this device");
}
let renderId = 0;

function nav(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

api.setUnauthorisedHandler(() => {
  api.setToken(null);
  session.me = null;
  session.companies.clear();
  if (store) forget(store);
  if (!location.hash.startsWith("#/login")) location.hash = "#/login?reason=expired";
});

function drawChrome(out, bare) {
  document.body.classList.toggle("bare", !!bare);
  const me = session.me;
  const langPick = html`<label class="sr-only" for="lang-switch">${t("Language")}</label
    ><select id="lang-switch" class="co-switch">
      ${LANGS.map(
        (l) =>
          html`<option value="${l.code}" ${l.code === getLang() ? raw(" selected") : ""}>
            ${l.name}
          </option>`,
      )}
    </select>`;
  const MAU = window.MAU,
    uname = me ? me.full_name || me.name || me.display_name || me.email || label(me.role) : "";
  $("who").innerHTML = me
    ? html`${out.company ? companySwitcher(session.list, out.company.id) : ""}${langPick}<span
          class="mau-user"
          ><span class="mau-avatar">${MAU ? MAU.initials(uname) : "U"}</span
          ><span class="mau-uname" title="${label(me.role)}">${uname}</span></span
        ><button class="mau-textbtn" type="button" id="top-signout">
          ${t("Sign out")}
        </button>`.toString()
    : "";
  if (MAU) MAU.setCrumb("Business Lab", out.title || "");
  translateShell();
  $("mainnav").innerHTML = me ? mainNav(me, out.company ? "companies" : out.nav).toString() : "";
  document.body.classList.remove("nav-open");
  $("menu-btn").setAttribute("aria-expanded", "false");
}

// Batch 38: every render draws into the same <main>, so listeners a view adds to it (wireActions and the views' own click handlers) used to pile up:
// after one save or refresh each button fired its handler twice (two dialogs, two requests). Listeners added to <main> now live for one render only.
let scope = null;
const nativeAdd = $("main").addEventListener.bind($("main"));
$("main").addEventListener = (type, fn, opts) =>
  nativeAdd(type, fn, {
    ...(typeof opts === "object" && opts ? opts : { capture: !!opts }),
    signal: scope ? scope.signal : undefined,
  });

// FE-FND-26: draw the saved copy of a screen, read-only, with a banner saying when it was saved. Returns false when there is no copy.
function showCopy(path) {
  const snap = store ? recall(store, "#" + path) : null;
  if (!snap) return false;
  const when = new Date(snap.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  drawChrome({ nav: "home" }, false);
  $("main").innerHTML = html`<p class="notice notice-info offline-copy" role="status">
      ${t(
        "You are offline. This is the copy of this screen saved at {time}. Nothing here can be changed until you reconnect.",
        { time: when },
      )}
    </p>
    ${raw(readOnly(snap.html))}`.toString();
  $("main").removeAttribute("aria-busy");
  document.title = `${snap.title} \u00b7 Virtual Business Lab`;
  announce(`${snap.title}: ${t("saved copy")}`);
  return true;
}

async function render() {
  const id = ++renderId;
  const main = $("main");
  const m = match(ROUTES, location.hash || "#/");
  const route = m.route;
  let netFail = null;
  if (!session.me && api.getToken()) {
    try {
      await session.load();
    } catch (e) {
      netFail = e; /* shown below as an offline error */
    }
  }
  if (route && !route.public && !session.me && isNetworkFailure(netFail) && showCopy(m.path))
    return;
  if (route && !route.public && !session.me) {
    return nav(
      buildHash(
        "/login",
        m.path !== "/"
          ? {
              next:
                "#" +
                m.path +
                (location.hash.includes("?") ? "?" + location.hash.split("?")[1] : ""),
            }
          : {},
      ),
    );
  }
  if (route && route.path === "/login" && session.me && !session.me.limited) return nav("#/");
  if (session.me?.limited && route && !route.limitedOk && !route.public)
    return nav("#/security?enrol=1");
  main.setAttribute("aria-busy", "true");
  let out;
  try {
    if (!route) out = await notFound();
    else {
      const ctx = {
        api,
        session,
        me: session.me,
        params: m.params,
        query: m.query,
        nav,
        refresh: render,
      };
      if (route.company) {
        ctx.company = await session.company(m.params.cid);
        await session.companyList();
      }
      out = await route.view(ctx);
    }
  } catch (e) {
    if (isNetworkFailure(e) && id === renderId && showCopy(m.path)) return; // FE-FND-26: the network is gone and we have a copy of this screen
    out = { title: "Problem", body: errorView(e, { asPage: true }), nav: "home" };
  }
  if (id !== renderId) return; // a newer navigation won
  drawChrome(out, out.bare);
  const tabs = out.company ? companyTabs(out.company, out.tab) : "";
  main.innerHTML = html`${tabs}
    <div class="content">${out.body}</div>`.toString();
  main.removeAttribute("aria-busy");
  document.title = `${out.title} \u00b7 Virtual Business Lab`;
  scope?.abort();
  scope = new AbortController(); // drop the previous page's listeners, then let this page add its own
  out.mount?.(main);
  if (store && !out.bare && session.me)
    remember(store, { hash: location.hash, title: out.title, html: main.innerHTML });
  const h = $("page-title");
  if (h) {
    h.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  announce(t("{title} loaded", { title: out.title }));
}

// Forms that only change the address (date ranges, pickers) carry data-nav. ":name" in the target is replaced by that field's value.
document.addEventListener("submit", (ev) => {
  const f = ev.target.closest("form[data-nav]");
  if (!f) return;
  ev.preventDefault();
  let target = f.dataset.nav;
  const q = {};
  for (const [k, v] of new FormData(f)) {
    if (target.includes(":" + k)) target = target.replace(":" + k, encodeURIComponent(String(v)));
    else q[k] = String(v);
  }
  const [path] = target.replace(/^#/, "").split("?");
  nav(buildHash(path, q));
});
document.addEventListener("click", (ev) => {
  if (ev.target.closest("#top-signout")) session.signOut();
  const mb = ev.target.closest("#menu-btn");
  if (mb) {
    const open = document.body.classList.toggle("nav-open");
    mb.setAttribute("aria-expanded", String(open));
  }
});
document.addEventListener("change", (ev) => {
  if (ev.target.id === "co-switch") nav(switchHash(location.hash, ev.target.value));
  if (ev.target.id === "lang-switch") {
    setLang(ev.target.value);
    render();
  } // FE-FND-25
});
window.addEventListener("hashchange", render);
setInterval(() => {
  session.refreshIfNeeded();
}, 60000); // FE-AUTH-07: silent refresh, no screen change
window.addEventListener("offline", () => {
  $("offline").hidden = false;
});
window.addEventListener("online", () => {
  $("offline").hidden = true;
});
render();
translateShell();

// FE-FND-24: keyboard shortcuts.
installShortcuts(document, (hash) => nav(hash));

// FE-FND-26: installable app shell. The worker only keeps the app's own files (see sw.js); the install button appears when the browser offers it.
let installEvt = null;
window.addEventListener("beforeinstallprompt", (ev) => {
  ev.preventDefault();
  installEvt = ev;
  const b = $("install-btn");
  if (b) b.hidden = false;
});
$("install-btn")?.addEventListener("click", async () => {
  if (!installEvt) return;
  installEvt.prompt();
  try {
    await installEvt.userChoice;
  } catch {
    /* dismissed */
  }
  installEvt = null;
  $("install-btn").hidden = true;
});
window.addEventListener("appinstalled", () => {
  const b = $("install-btn");
  if (b) b.hidden = true;
});
if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/app/sw.js", { scope: "/app" }).catch(() => {
      /* private mode or blocked: the app works without it */
    });
  });
}
