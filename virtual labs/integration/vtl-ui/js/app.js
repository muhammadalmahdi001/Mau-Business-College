// The Virtual Technology Lab: shell, navigation and routing. Same layout and behaviour as the Virtual Business Lab.
import { $, html, raw, mount } from "./html.js";
import { me, signOut } from "./session.js";
import { loadModel } from "./catalogue.js";
import { dashboard, labs, area, practice, portfolio, staffTools, about } from "./views.js";
import { exerciseView } from "./exercise.js";
import { setTextFilter } from "./results.js";
import { pageHeader, notice } from "./ui.js";
import { ROLE_LABEL } from "./labels.js";

const main = $("#main"),
  navEl = $("#mainnav"),
  who = $("#who"),
  BRAND = "Virtual Technology Lab";
let model = null,
  user = null,
  seq = 0;

function navItems() {
  const items = [
    ["Dashboard", "#/"],
    ["Labs", "#/labs"],
    ["My practice", "#/practice"],
    ["My portfolio", "#/portfolio"],
  ];
  if (user.role !== "student") {
    items.push(["Staff tools", "#/staff"]);
    for (const [label, tool] of [
      ["Timetable", "timetable"],
      ["Exam seating", "seating"],
    ]) {
      const e = model.tool(tool);
      if (e) items.push([label, model.href(e)]);
    }
  }
  items.push(["About this Lab", "#/about"]);
  return items;
}
const NAV_GROUPS = [
  ["Overview", "grid", ["Dashboard"]],
  ["Practical labs", "brief", ["Labs", "My practice"]],
  ["Assessment & results", "check", ["My portfolio"]],
  ["Staff", "cog", ["Staff tools", "Timetable", "Exam seating"]],
  ["Help & support", "chat", ["About this Lab"]],
];
function drawNav() {
  const here = location.hash || "#/",
    items = navItems();
  const best = items
    .filter(([, h]) =>
      h === "#/"
        ? here === "#/" || here === "" || here === "#"
        : here === h || here.startsWith(`${h}/`),
    )
    .sort((a, b) => b[1].length - a[1].length)[0];
  const M = window.MAU;
  if (!M) {
    mount(
      navEl,
      html`<ul>
        ${items.map(
          ([t, h]) =>
            html`<li>
              <a href="${h}" ${best && best[1] === h ? raw('aria-current="page"') : ""}>${t}</a>
            </li>`,
        )}
      </ul>`,
    );
    return;
  }
  const groups = NAV_GROUPS.map(([label, icon, names]) => ({
    label,
    icon,
    items: names
      .map((n) => items.find(([t]) => t === n))
      .filter(Boolean)
      .map(([t, h]) => ({ label: t, href: h, on: !!best && best[1] === h })),
  })).filter((g) => g.items.length);
  navEl.replaceChildren(
    ...new DOMParser().parseFromString(M.groupMenu(groups), "text/html").body.childNodes,
  );
  M.setCrumb("Technology Lab", best ? best[0] : "");
}
function bare(message) {
  document.body.classList.add("bare");
  document.title = `Sign in · ${BRAND}`;
  const M = window.MAU,
    msg =
      message || "The Technology Lab opens from the platform home. One sign-in opens both labs.";
  const link = html`<p>
    <a class="btn btn-primary" href="/platform/">Go to the platform home</a>
  </p>`;
  if (M)
    mount(
      main,
      html`${raw(M.publicHeader())}
        <div class="mau-login">
          <section class="mau-login-photo" aria-hidden="true">
            <div>
              <p>Pick up where you left off.</p>
              <p>Your practical labs, simulations and evidence are all in your account.</p>
            </div>
          </section>
          <section class="mau-login-pane">
            <div class="mau-login-card">
              ${raw(M.logoImg())}
              <div class="mau-kicker">Student &amp; staff sign in</div>
              <h1 id="page-title" class="mau-h1" tabindex="-1">Sign in to continue</h1>
              <p class="muted">${msg}</p>
              ${link}
            </div>
          </section>
        </div>`,
    );
  else
    mount(
      main,
      html`<div class="login">
        <div class="login-card">
          <h1 id="page-title" tabindex="-1">Sign in to continue</h1>
          <p>${msg}</p>
          ${link}
        </div>
      </div>`,
    );
  main.setAttribute("aria-busy", "false");
  $("#page-title")?.focus();
}
const fail = (e) =>
  html`${pageHeader({ title: "Something went wrong" })}${notice(
    "error",
    html`<p>${e?.message || "This page could not be shown."}</p>
      <p><a href="#/">Back to the dashboard</a></p>`,
  )}`;

async function route() {
  const mine = ++seq;
  document.body.classList.remove("nav-open");
  $("#menu-btn")?.setAttribute("aria-expanded", "false");
  const parts = location.hash
    .replace(/^#\/?/, "")
    .split("/")
    .filter(Boolean)
    .map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return p;
      }
    });
  if (parts.length === 1 && /^[A-Z]+-\d+$/.test(parts[0])) {
    const e = model.byId.get(parts[0]);
    location.replace(e && !e.unlisted ? model.href(e) : "#/");
    return;
  } // older links such as /vtl/#CYB-003
  const ctx = { model, me: user };
  let view;
  const [a, b, c] = parts;
  if (!a) view = () => dashboard(ctx);
  else if (a === "labs" && !b) view = () => labs(ctx);
  else if (a === "labs" && b && !c) view = () => area(ctx, b);
  else if (a === "labs" && c) view = () => exerciseView(ctx, b, c);
  else if (a === "practice") view = () => practice(ctx);
  else if (a === "portfolio") view = () => portfolio(ctx);
  else if (a === "staff") view = () => staffTools(ctx);
  else if (a === "about") view = () => about(ctx);
  else
    view = () => ({
      title: "Not found",
      body: html`${pageHeader({ title: "We could not find that page" })}${notice(
        "warn",
        html`<p><a href="#/">Back to the dashboard</a></p>`,
      )}`,
    });
  main.setAttribute("aria-busy", "true");
  drawNav();
  let v;
  try {
    v = await view();
  } catch (e) {
    v = { title: "Something went wrong", body: fail(e) };
  }
  if (mine !== seq) return; // a newer page was asked for while this one loaded
  mount(main, v.body);
  main.setAttribute("aria-busy", "false");
  document.title = `${v.title} · ${BRAND}`;
  try {
    v.after?.(main);
  } catch (e) {
    console.error(e);
  }
  window.scrollTo(0, 0);
  ($("#page-title") || main).focus({ preventScroll: true });
}

async function boot() {
  user = me();
  if (!user) return bare();
  const nm = user.name || user.email || ROLE_LABEL[user.role] || user.role;
  mount(
    who,
    html`<span class="mau-user"
        ><span class="mau-avatar">${window.MAU ? window.MAU.initials(nm) : "U"}</span
        ><span class="mau-uname" title="${ROLE_LABEL[user.role] || user.role}">${nm}</span></span
      ><button class="mau-textbtn" id="signout" type="button">Sign out</button>`,
  );
  if (window.MAU) {
    $("#theme-btn").textContent = window.MAU.themeGlyph();
    window.MAU.bindShell(document.body);
    window.MAU.bindMenuSearch($("#menu-q"), navEl);
    window.MAU.bindHeadSearch($("#head-q"), navEl);
    $("#back-portal").setAttribute("href", window.MAU.portalUrl);
  }
  $("#signout").addEventListener("click", signOut);
  $("#menu-btn").addEventListener("click", () => {
    const open = document.body.classList.toggle("nav-open");
    $("#menu-btn").setAttribute("aria-expanded", String(open));
  });
  try {
    model = await loadModel();
    setTextFilter(model.text);
  } catch (e) {
    mount(main, fail(e));
    main.setAttribute("aria-busy", "false");
    return;
  }
  window.addEventListener("hashchange", route);
  route();
}
document.addEventListener("submit", (e) => {
  if (e.target.matches("[data-nosubmit]")) e.preventDefault();
});
document.addEventListener("vtl:expired", () => {
  who.replaceChildren();
  bare("Your session has ended. Sign in again from the platform home to carry on.");
});
window.addEventListener("offline", () => {
  $("#offline").hidden = false;
});
window.addEventListener("online", () => {
  $("#offline").hidden = true;
});
boot();
