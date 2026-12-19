// Platform home: unified sign-in. Writes the two tokens into sessionStorage under the exact keys each frontend already
// reads (VBL: "vbl.token", VTL: "vtl-token"), so both open already signed in on this one origin. No subsystem file is changed.
import { t, applyI18n, mountSwitcher } from "/platform/i18n.js";
const $ = (id) => document.getElementById(id),
  API = "/api/v1/integration";
let MODE = {};
const KEYS = { vbl: "vbl.token", vtl: "vtl-token", session: "mau.session" };
const get = (k) => {
  try {
    return sessionStorage.getItem(k);
  } catch {
    return null;
  }
};
const set = (k, v) => {
  try {
    v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v);
  } catch {
    /* storage blocked */
  }
};
async function j(path, opts = {}) {
  const r = await fetch(API + path, {
    ...opts,
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
  });
  let b = null;
  try {
    b = await r.json();
  } catch {
    /* empty */
  }
  return { ok: r.ok, status: r.status, body: b };
}
const li = (text, cls) => {
  const e = document.createElement("li");
  e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const el = (tag, attrs = {}, text) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
};
function placeHelp(which) {
  // the Help link stays reachable before sign-in: it sits under the sign-in button, then returns to the menu
  const a = $("helpLink");
  if (!a) return;
  window.__helpHome = window.__helpHome || a.parentElement;
  if (which === "signin") {
    let box = document.getElementById("signinHelp");
    if (!box) {
      box = el("p", { id: "signinHelp", class: "links" });
      document.querySelector(".mau-login-card").append(box);
    }
    box.append(a);
  } else if (window.__helpHome) window.__helpHome.append(a);
}
function placeLang(which) {
  placeHelp(which); // the language picker lives in the top strip on the sign-in screen and in the header once signed in
  const lang = $("lang"),
    lab = document.querySelector("label[for=lang]");
  if (!lang) return;
  if (which === "home") {
    const slot = document.querySelector(".mau-head .mau-spacer");
    if (slot && lang.parentElement !== slot.parentElement) slot.after(lab, lang);
  } else {
    const strip = document.querySelector(".mau-strip > div");
    if (strip) {
      strip.append(lab, lang);
      lang.classList.add("inline");
    }
  }
}
function show(which) {
  placeLang(which);
  const mainEl = $("main"); // one <main> landmark: it sits in the sign-in view until sign-in, then moves under the header
  if (which === "home") {
    document.querySelector(".mau-col").append(mainEl);
    mainEl.className = "mau-main";
  } else {
    $("signinView").append(mainEl);
    mainEl.className = "";
  }
  $("signinMain").hidden = which !== "signin";
  $("home").hidden = which !== "home";
  $("signinView").hidden = which !== "signin";
  $("appShell").hidden = which !== "home";
  document.body.classList.toggle("mau-signed-in", which === "home");
  const b = $("envBanner"),
    col = document.querySelector(".mau-col");
  if (which === "home") col.prepend(b);
  else document.body.prepend(b);
}
// MAU look: public header on the sign-in screen, theme toggle, sidebar controls (same behaviour as the main portal)
const MAU = window.MAU;
if (MAU) {
  $("pubhead").replaceChildren(
    ...new DOMParser().parseFromString(MAU.publicHeader(), "text/html").body.childNodes,
  );
  $("backPortal").setAttribute("href", MAU.portalUrl);
  const tb = $("themeBtn");
  tb.textContent = MAU.themeGlyph();
  MAU.bindShell($("appShell"));
  MAU.bindMenuSearch($("menuQ"), $("menu"));
}

const LAB_URL = { vbl: "/app", vtl: "/vtl/" };
function store(s) {
  set(KEYS.vbl, s.vbl.token);
  set(KEYS.vtl, s.vtl.access ? s.vtl.token : null);
  set(
    KEYS.session,
    JSON.stringify({
      unified_id: s.unified.unified_id,
      role: s.unified.role,
      vtl: s.vtl.access ? "ok" : s.vtl.reason,
    }),
  );
}
// Hand-off (new tab) and portal return: both arrive as a URL fragment, are consumed once, and the fragment is removed before anything else runs.
async function boot() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (![...h.keys()].length) return;
  history.replaceState(null, "", location.pathname + location.search);
  if (h.get("handoff")) {
    const r = await j("/auth/handoff/redeem", {
      method: "POST",
      body: JSON.stringify({ code: h.get("handoff") }),
    });
    if (r.ok) {
      set(KEYS.vbl, r.body.vbl_token);
      set(KEYS.vtl, r.body.vtl_token);
      const p = h.get("path"),
        to =
          p && /^\/(app|vtl\/)[A-Za-z0-9#/_.-]{0,120}$/.test(p) && !p.includes("..")
            ? p
            : LAB_URL[h.get("to")];
      if (to) {
        location.replace(to);
        return "redirect";
      }
    } else
      $("msg").textContent = "That link has expired. Open the lab again from the platform home.";
  }
  if (h.get("assertion")) {
    const r = await j("/auth/portal-sso", {
      method: "POST",
      body: JSON.stringify({ assertion: h.get("assertion") }),
    });
    if (r.ok) store(r.body);
    else $("msg").textContent = (r.body && r.body.error) || t("err.portal");
  }
}
async function chrome() {
  const m = await j("/auth/mode");
  if (!m.ok) return;
  MODE = m.body;
  $("envBanner").hidden = m.body.environment === "production";
  const portalUrl =
    m.body.oidc && m.body.login_mode !== "gateway"
      ? `${API}/auth/oidc/start`
      : m.body.login_mode !== "gateway" && m.body.portal_login_url;
  $("portalRow").hidden = !portalUrl;
  if (portalUrl) $("portalLink").setAttribute("href", portalUrl);
  if (m.body.login_mode === "portal") {
    $("loginForm").hidden = true;
    $("h-signin").textContent = t("signin.portalTitle");
  }
  if (m.body.notice) {
    $("noticeText").textContent = m.body.notice.text;
    $("noticeBox").hidden = false;
  }
}
// INT-191: with per-lab host names the tokens cannot be shared between origins, so the lab is opened through the same one-time hand-over
async function openLab(lab, path) {
  const origin = MODE.lab_hosts && MODE.lab_hosts[lab];
  if (!origin || origin === location.origin) return false;
  const hd = { Authorization: `Bearer ${get(KEYS.vbl)}` };
  if (get(KEYS.vtl)) hd["X-VTL-Token"] = get(KEYS.vtl);
  const r = await j("/auth/handoff", { method: "POST", headers: hd });
  if (!r.ok) {
    $("msg").textContent = t("err.newtab");
    return true;
  }
  location.assign(
    `${origin}/platform/#handoff=${encodeURIComponent(r.body.code)}&to=${lab}${path ? `&path=${encodeURIComponent(path)}` : ""}`,
  );
  return true;
}
async function openInNewTab(lab) {
  const hd = { Authorization: `Bearer ${get(KEYS.vbl)}` };
  if (get(KEYS.vtl)) hd["X-VTL-Token"] = get(KEYS.vtl);
  const r = await j("/auth/handoff", { method: "POST", headers: hd });
  if (!r.ok) {
    $("msg").textContent = t("err.newtab");
    return;
  }
  window.open(`/platform/#handoff=${encodeURIComponent(r.body.code)}&to=${lab}`, "_blank");
}
const rows = (items) =>
  items.length
    ? items.map((x) =>
        li(
          `${x.unit_ref || x.competency_ref || x.key}: ${x.outcome || (x.score != null ? `${x.score}/${x.max_score}` : x.kind)}`,
        ),
      )
    : [li(t("dash.none"))];
async function renderResults(auth) {
  const r = await j("/results/mine", { headers: auth });
  if (!r.ok) return;
  $("resOfficial").replaceChildren(...rows(r.body.official));
  $("resLab").replaceChildren(...rows(r.body.lab));
}
// INT-155: progress, next sessions, calendar, worklist, timeline, search, deep links (all read-only views over the gateway's own records)
const stat = (n, label) => {
  const d = el("div", { class: "stat" });
  d.append(el("b", {}, String(n)), el("span", {}, label));
  return d;
};
async function renderDashboard(auth) {
  const r = await j("/me/dashboard", { headers: auth });
  if (!r.ok) return;
  const d = r.body;
  $("stats").replaceChildren(
    stat(d.results.official, t("dash.official")),
    stat(d.results.lab, t("dash.lab")),
    stat(d.competencies.competent, t("dash.competent")),
    stat(d.competencies.not_yet_competent, t("dash.notyet")),
    stat(
      `${d.evidence.items} (${d.evidence.by_decision.pending} ${t("dash.awaiting")})`,
      t("dash.evidence"),
    ),
    stat(d.attendance.rate_pct == null ? "–" : `${d.attendance.rate_pct}%`, t("dash.attendance")),
  );
  $("next").replaceChildren(
    ...(d.timetable.upcoming.length
      ? d.timetable.upcoming.map((x) =>
          li(
            `${new Date(x.starts_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · ${x.title}${x.location ? " · " + x.location : ""}`,
          ),
        )
      : [li(t("dash.nonext"))]),
  );
}
async function renderTimeline(auth) {
  const kind = $("tlKind").value,
    r = await j(`/me/timeline?limit=15${kind ? "&kinds=" + kind : ""}`, { headers: auth });
  if (!r.ok) return;
  $("timeline").replaceChildren(
    ...(r.body.items.length
      ? r.body.items.map((i) => {
          const e = li("");
          e.append(
            el("span", { class: "tag" }, t("tl." + i.kind)),
            document.createTextNode(
              `${new Date(i.at).toLocaleDateString()} · ${i.title}${i.detail ? " · " + i.detail : ""}`,
            ),
          );
          return e;
        })
      : [li(t("dash.none"))]),
  );
}
async function renderWorklist(auth, role) {
  if (!["trainer", "assessor", "institution_admin", "platform_admin", "qa"].includes(role)) return;
  const r = await j("/staff/worklist", { headers: auth });
  if (!r.ok) return;
  $("workCard").hidden = false;
  const row = (x) =>
    li(
      `${x.learner} · ${x.competency_ref || x.unit_ref || x.evidence} v${x.version} · ${x.age_days} d${x.age_days >= r.body.stale_after_days ? " · " + t("work.stale", { n: r.body.stale_after_days }) : ""}`,
      x.age_days >= r.body.stale_after_days ? "warn" : "",
    );
  $("workList").replaceChildren(
    ...(r.body.awaiting_decision.length
      ? r.body.awaiting_decision.slice(0, 20).map(row)
      : [li(t("work.empty"))]),
  );
  $("workRe").replaceChildren(
    ...(r.body.awaiting_resubmission.length
      ? r.body.awaiting_resubmission.slice(0, 20).map(row)
      : [li(t("work.empty"))]),
  );
}
async function goTo(link) {
  const r = await j(
    `/links/resolve?lab=${link.lab}${link.service ? "&service=" + encodeURIComponent(link.service) : ""}${link.page ? "&page=" + encodeURIComponent(link.page) : ""}`,
    { headers: { Authorization: `Bearer ${get(KEYS.vbl)}` } },
  );
  if (!r.ok) return;
  if (await openLab(link.lab, link.path)) return;
  location.assign(r.body.path);
}
$("searchForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const q = $("q").value.trim(),
    out = $("searchOut");
  if (q.length < 2) {
    out.replaceChildren(li(t("search.short")));
    return;
  }
  const r = await j(`/search?q=${encodeURIComponent(q)}`, {
    headers: { Authorization: `Bearer ${get(KEYS.vbl)}` },
  });
  if (!r.ok) {
    out.replaceChildren(li(t("search.short")));
    return;
  }
  out.replaceChildren(
    ...(r.body.items.length
      ? r.body.items.map((x) => {
          const e = li("");
          e.append(
            el("span", { class: "tag" }, x.kind),
            document.createTextNode(x.title + (x.snippet ? ` · ${x.snippet}` : "")),
          );
          if (x.kind === "unit") {
            const b = el("button", { type: "button", class: "link" }, ` ${t("search.open")}`);
            b.addEventListener("click", async () => {
              const u = await j(`/links/unit/${encodeURIComponent(x.key)}`, {
                headers: { Authorization: `Bearer ${get(KEYS.vbl)}` },
              });
              if (u.ok && u.body.links.length) {
                const l = u.body.links[0];
                await goTo({
                  lab: l.lab,
                  path: l.path,
                  service: l.path.startsWith("/vtl/#") ? l.path.slice(6) : undefined,
                  page: l.path.startsWith("/app#/") ? l.path.slice(6) : undefined,
                });
              }
            });
            e.append(b);
          }
          return e;
        })
      : [li(t("search.none"))]),
  );
});
$("tlKind").addEventListener("change", () => {
  const tok = get(KEYS.vbl);
  if (tok) renderTimeline({ Authorization: `Bearer ${tok}` });
});
$("ics").addEventListener("click", async () => {
  const r = await fetch(`${API}/me/timetable.ics`, {
    headers: { Authorization: `Bearer ${get(KEYS.vbl)}` },
  });
  if (!r.ok) return;
  const url = URL.createObjectURL(await r.blob()),
    a = el("a", { href: url, download: "mau-timetable.ics" });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});
for (const [id, lab] of [
  ["tileVbl", "vbl"],
  ["tileVtl", "vtl"],
])
  $(id).addEventListener("click", async (ev) => {
    if (MODE.lab_hosts && MODE.lab_hosts[lab] && $(id).getAttribute("aria-disabled") !== "true") {
      ev.preventDefault();
      await openLab(lab);
    }
  });
async function renderHome() {
  const tok = get(KEYS.vbl);
  if (!tok) return show("signin");
  const auth = { Authorization: `Bearer ${tok}` };
  const me = await j("/me", { headers: auth });
  if (!me.ok) {
    set(KEYS.vbl, null);
    set(KEYS.vtl, null);
    set(KEYS.session, null);
    return show("signin");
  }
  show("home");
  $("who").textContent = `${me.body.role.replace("_", " ")} · ${me.body.institution_code}`;
  if (MAU) $("avatar").textContent = MAU.initials(me.body.role.replace("_", " "));
  const env = await j("/practice/environments", { headers: auth });
  if (env.ok) {
    $("basis").textContent = env.body.basis;
    const vtlHasToken = !!get(KEYS.vtl);
    for (const [k, id, pill] of [
      ["vbl", "tileVbl", "pillVbl"],
      ["vtl", "tileVtl", "pillVtl"],
    ]) {
      const lab = env.body.labs[k],
        usable = lab.available && (k === "vbl" || vtlHasToken);
      $(id).setAttribute("aria-disabled", usable ? "false" : "true");
      if (!usable) $(id).removeAttribute("href");
      $(pill).textContent = usable
        ? t("pill.open")
        : k === "vtl" && lab.available
          ? t("pill.reauth")
          : lab.reason || t("pill.unavailable");
    }
    const ul = $("status");
    ul.replaceChildren(
      ...Object.entries(env.body.services).map(([n, s]) =>
        li(`${n.toUpperCase()}: ${t("state." + s.state)}`, s.state === "up" ? "up" : "down"),
      ),
    );
  }
  await Promise.all([
    renderDashboard(auth),
    renderTimeline(auth),
    renderWorklist(auth, me.body.role),
  ]);
  await renderResults(auth);
  const notes = await j("/data/notification?limit=10", { headers: auth });
  $("notes").replaceChildren(
    ...(notes.ok && notes.body.items.length
      ? notes.body.items.map((n) =>
          li(
            `${n.data.title}${n.data.body ? " — " + n.data.body : ""}`,
            n.data.severity === "critical" ? "down" : n.data.severity === "warning" ? "warn" : "",
          ),
        )
      : [li("No notifications.")]),
  );
}

$("loginForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = $("submit"),
    msg = $("msg");
  msg.textContent = "";
  btn.disabled = true;
  try {
    const body = { email: $("email").value.trim(), password: $("password").value };
    if (!$("codeRow").hidden && $("code").value) body.code = $("code").value.trim();
    if (MODE.notice && MODE.notice.enforce && !$("noticeAck").checked) {
      msg.textContent = t("notice.required");
      return;
    }
    const r = await j("/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
      headers: MODE.notice && $("noticeAck").checked ? { "X-Mau-Notice": MODE.notice.version } : {},
    });
    if (!r.ok) {
      const tx = (r.body && (r.body.error || r.body.detail)) || t("err.signin");
      if (/code|mfa|second factor/i.test(tx)) {
        $("codeRow").hidden = false;
        $("code").focus();
      }
      msg.textContent =
        r.status === 429 ? t("err.rate") : r.status === 428 ? t("notice.required") : tx;
      return;
    }
    store(r.body);
    $("password").value = "";
    await renderHome();
  } catch {
    msg.textContent = t("err.unreachable");
  } finally {
    btn.disabled = false;
  }
});
$("signout").addEventListener("click", async () => {
  const headers = {};
  if (get(KEYS.vbl)) headers.Authorization = `Bearer ${get(KEYS.vbl)}`;
  if (get(KEYS.vtl)) headers["X-VTL-Token"] = get(KEYS.vtl);
  await j("/auth/logout", { method: "POST", headers }).catch(() => {});
  for (const k of Object.values(KEYS)) set(k, null);
  show("signin");
});
$("signoutTop").addEventListener("click", () => $("signout").click());
$("newTabVbl").addEventListener("click", () => openInNewTab("vbl"));
$("newTabVtl").addEventListener("click", () => openInNewTab("vtl"));
mountSwitcher($("lang"), () => {
  if (!$("home").hidden) renderHome();
});
applyI18n();
chrome()
  .then(boot)
  .then((x) => {
    if (x !== "redirect") renderHome();
  });
