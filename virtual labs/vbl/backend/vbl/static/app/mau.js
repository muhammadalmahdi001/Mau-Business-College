/* MAU Business College — shared helpers for every page of the Virtual Practical Platform.
   Classic script (no modules) so any page can load it; exposes window.MAU. */
(function () {
  "use strict";
  var KEY = "kvbdtc_theme"; // same key as the main portal, so the light/dark choice follows the user across both
  var root = document.documentElement;
  var cur = document.currentScript;
  var base = cur && cur.src ? cur.src.replace(/[^\/]*$/, "") : "";
  function stored() {
    try {
      return localStorage.getItem(KEY);
    } catch (e) {
      return null;
    }
  }
  function systemDark() {
    return !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  }
  function isDark() {
    var s = stored();
    return s ? s === "dark" : systemDark();
  }
  function apply() {
    var d = isDark();
    root.classList.toggle("dark", d);
    root.setAttribute("data-theme", d ? "dark" : "light");
    var m = document.querySelector("meta[name=theme-color]");
    if (m) m.setAttribute("content", d ? "#121619" : "#1B3A4B");
  }
  apply();
  if (window.matchMedia) {
    try {
      matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () {
        if (!stored()) apply();
      });
    } catch (e) {}
  }
  window.addEventListener("storage", function (e) {
    if (e.key === KEY) apply();
  });

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  var I = {
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    panel:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15"/></svg>',
    search:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/></svg>',
    check:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>',
    coins:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/></svg>',
    cog: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/></svg>',
    brief:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="7.5" width="17" height="12" rx="2"/><path d="M9 7.5v-2h6v2M3.5 13h17"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>',
    close:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  };
  var GROUP_ICONS = ["grid", "book", "check", "coins", "brief", "chat", "cog"];

  var MAU = {
    name: "MAU Business College",
    short: "MAU",
    tagline: "Skills for a Better Future",
    base: base,
    icons: I,
    esc: esc,
    key: KEY,
    logo: base + "mau-logo.png",
    get portalUrl() {
      return String(window.MAU_PORTAL_URL || "/");
    },
    isDark: isDark,
    applyTheme: apply,
    setTheme: function (t) {
      try {
        if (t === "system") localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, t);
      } catch (e) {}
      apply();
    },
    toggleTheme: function () {
      MAU.setTheme(isDark() ? "light" : "dark");
      return isDark();
    },
    themeGlyph: function () {
      return isDark() ? "\u2600\uFE0F" : "\uD83C\uDF19";
    },
    logoImg: function (cls) {
      return (
        '<img class="mau-logo ' +
        (cls || "") +
        '" src="' +
        esc(MAU.logo) +
        '" alt="MAU Business College logo" decoding="async">'
      );
    },
    initials: function (name) {
      var p = String(name || "?")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      return ((p[0] || "?")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
    },
    /* sidebar top block: logo, college name, role label (identical to the portal) */
    sideBrand: function (role, href) {
      return (
        '<div class="mau-side-brand">' +
        MAU.logoImg() +
        '<p class="mau-side-name">' +
        esc(MAU.name) +
        '</p><p class="mau-side-role">' +
        esc(role || "") +
        "</p>" +
        '<button type="button" class="mau-iconbtn mau-side-close" data-mau="close-nav" aria-label="Close menu">' +
        I.close +
        "</button></div>"
      );
    },
    menuSearch: function (id) {
      return (
        '<div class="mau-menu-search"><label>' +
        I.search +
        '<input id="' +
        (id || "mau-menu-q") +
        '" type="search" placeholder="Search menu..." autocomplete="off" aria-label="Search menu"></label></div>'
      );
    },
    /* grouped menu using <details>; groups = [{label, icon, items:[{href,label,on,count}]}] */
    groupMenu: function (groups, opts) {
      opts = opts || {};
      return groups
        .map(function (g, i) {
          var here = g.items.some(function (x) {
            return x.on;
          });
          var open = here || g.open;
          return (
            '<details class="mau-group"' +
            (open ? " open" : "") +
            (here ? " data-here" : "") +
            '><summary><span class="gi">' +
            I[g.icon || GROUP_ICONS[i % GROUP_ICONS.length]] +
            '</span><span class="gl">' +
            esc(g.label) +
            '</span><span class="gc">' +
            g.items.length +
            '</span><span class="gv">' +
            I.chev +
            "</span></summary><ul>" +
            g.items
              .map(function (x) {
                return (
                  '<li><a href="' +
                  esc(x.href) +
                  '"' +
                  (x.on ? ' aria-current="page"' : "") +
                  (x.attrs || "") +
                  ">" +
                  esc(x.label) +
                  "</a></li>"
                );
              })
              .join("") +
            "</ul></details>"
          );
        })
        .join("");
    },
    /* filter menu links as the user types; call again after the menu is re-rendered */
    bindMenuSearch: function (input, menu) {
      if (!input || !menu || input.__mau) return;
      input.__mau = 1;
      function run() {
        var q = input.value.trim().toLowerCase();
        menu.querySelectorAll("details.mau-group").forEach(function (d) {
          var any = false;
          d.querySelectorAll("li").forEach(function (li) {
            var m = !q || li.textContent.toLowerCase().indexOf(q) >= 0;
            li.hidden = !m;
            if (m) any = true;
          });
          d.hidden = !!q && !any;
          if (q && any) d.open = true;
        });
      }
      input.addEventListener("input", run);
      new MutationObserver(run).observe(menu, { childList: true });
    },
    /* header search for the labs: Enter jumps to the first menu entry that matches */
    bindHeadSearch: function (input, menu) {
      if (!input || !menu || input.__mau) return;
      input.__mau = 1;
      input.addEventListener("keydown", function (e) {
        if (e.key !== "Enter") return;
        var q = input.value.trim().toLowerCase();
        if (!q) return;
        e.preventDefault();
        var hit = Array.prototype.find.call(menu.querySelectorAll("a"), function (a) {
          return a.textContent.toLowerCase().indexOf(q) >= 0;
        });
        if (hit) {
          input.value = "";
          input.blur();
          hit.click();
        } else {
          input.setCustomValidity("No match");
          input.reportValidity && input.reportValidity();
          setTimeout(function () {
            input.setCustomValidity("");
          }, 1500);
        }
      });
    },
    headHTML: function (o) {
      o = o || {};
      return (
        '<button type="button" class="mau-iconbtn mau-burger" data-mau="open-nav" aria-label="Open menu">' +
        I.menu +
        "</button>" +
        '<p class="mau-crumb" aria-label="Breadcrumb"><span class="g">' +
        esc(o.group || "Virtual Practical Platform") +
        '</span><span class="sep">\u203A</span><span class="p" id="mau-crumb-page">' +
        esc(o.page || "") +
        "</span></p>" +
        '<span class="mau-spacer"></span>' +
        '<div class="mau-hsearch"><input type="search" id="mau-head-q" placeholder="Search programmes, library, students" aria-label="Search" autocomplete="off"></div>' +
        '<button type="button" class="mau-iconbtn" data-mau="theme" aria-label="Toggle light and dark mode" title="Toggle theme">' +
        MAU.themeGlyph() +
        "</button>" +
        '<span class="mau-iconbtn mau-bell" aria-hidden="true">' +
        I.bell +
        "</span>" +
        '<span class="mau-user"><span class="mau-avatar" id="mau-avatar">' +
        esc(o.initials || "U") +
        '</span><span class="mau-uname" id="mau-uname">' +
        esc(o.name || "User") +
        "</span></span>" +
        '<button type="button" class="mau-textbtn" data-mau="signout" id="mau-signout">Sign out</button>'
      );
    },
    setUser: function (name) {
      var a = document.getElementById("mau-avatar"),
        n = document.getElementById("mau-uname");
      if (a) a.textContent = MAU.initials(name);
      if (n) n.textContent = name || "User";
    },
    setCrumb: function (group, page) {
      var p = document.getElementById("mau-crumb-page");
      if (p) p.textContent = page || "";
      var g = document.querySelector(".mau-crumb .g");
      if (g && group) g.textContent = group;
    },
    publicHeader: function () {
      var u = MAU.portalUrl.replace(/\/$/, "");
      return (
        '<div class="mau-strip"><div><span>Admissions: admissions@mau.ac.ke \u00B7 +254 700 000 000</span><span><a href="' +
        esc(u + "/verify") +
        '">Verify a certificate</a><a href="' +
        esc(u + "/login") +
        '">Student &amp; staff sign in</a></span></div></div>' +
        '<header class="mau-pub"><div><a class="mau-brandlink" href="' +
        esc(u + "/") +
        '">' +
        MAU.logoImg() +
        '<span class="mau-brandname">MAU Business College</span></a>' +
        '<nav aria-label="Main"><a href="' +
        esc(u + "/programmes") +
        '">Programmes</a><a href="' +
        esc(u + "/how-to-apply") +
        '">How to apply</a><a href="' +
        esc(u + "/about") +
        '">About us</a><a href="' +
        esc(u + "/accreditation") +
        '">Accreditation</a><a href="' +
        esc(u + "/faqs") +
        '">FAQs</a></nav>' +
        '<div class="acts"><a href="' +
        esc(u + "/login") +
        '">Sign in</a><a class="mau-btn" href="' +
        esc(u + "/apply") +
        '">Apply now</a></div></div></header>'
      );
    },
    loginSplit: function (o) {
      return (
        MAU.publicHeader() +
        '<main class="mau-login" id="main"><section class="mau-login-photo" aria-hidden="true"><div><p>' +
        esc(o.photoTitle || "Pick up where you left off.") +
        "</p><p>" +
        esc(
          o.photoText || "Your practical labs, simulations and evidence are all in your account.",
        ) +
        "</p></div></section>" +
        '<section class="mau-login-pane"><div class="mau-login-card">' +
        MAU.logoImg() +
        '<div class="mau-kicker">' +
        esc(o.kicker || "Student & staff sign in") +
        '</div><h1 class="mau-h1">' +
        esc(o.title || "Welcome back") +
        "</h1>" +
        (o.body || "") +
        "</div></section></main>"
      );
    },
    /* wire the shell controls inside root (theme toggle, burger, backdrop). Sign out is wired by each app. */
    bindShell: function (appEl) {
      if (!appEl || appEl.__mau) return;
      appEl.__mau = 1;
      appEl.addEventListener("click", function (e) {
        var t = e.target.closest && e.target.closest("[data-mau]");
        if (!t) return;
        var a = t.getAttribute("data-mau");
        if (a === "theme") {
          MAU.toggleTheme();
          t.textContent = MAU.themeGlyph();
        } else if (a === "open-nav") appEl.classList.add("nav-open");
        else if (a === "close-nav") appEl.classList.remove("nav-open");
        else if (a === "toggle-nav") appEl.classList.toggle("nav-collapsed");
      });
      var bd = appEl.querySelector(".mau-backdrop");
      if (bd)
        bd.addEventListener("click", function () {
          appEl.classList.remove("nav-open");
        });
      appEl.addEventListener("click", function (e) {
        if (
          e.target.closest &&
          e.target.closest(".mau-side a") &&
          matchMedia("(max-width:1023px)").matches
        )
          appEl.classList.remove("nav-open");
      });
      window.addEventListener("storage", function (e) {
        if (e.key === KEY) {
          var b = appEl.querySelector("[data-mau=theme]");
          if (b) b.textContent = MAU.themeGlyph();
        }
      });
    },
  };
  window.MAU = MAU;
})();
