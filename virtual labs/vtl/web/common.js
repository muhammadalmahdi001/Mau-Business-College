// Shared helpers for every VTL page. API base is RELATIVE so the app works unchanged when the portal mounts it under /vtl/ (VTL_BASE_PATH).
export const $ = (s, r = document) => r.querySelector(s);
export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
export const getToken = () => {
  try {
    return sessionStorage.getItem("vtl-token");
  } catch {
    return null;
  }
};
export const setToken = (t) => {
  try {
    t ? sessionStorage.setItem("vtl-token", t) : sessionStorage.removeItem("vtl-token");
  } catch {
    /* storage blocked: stay signed-in for this page only */
  }
};
export const me = () => {
  const t = getToken();
  if (!t) return null;
  try {
    return JSON.parse(atob(t.split(".")[0].replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return null;
  }
};
export async function api(p, o = {}) {
  const t = getToken(),
    r = await fetch("api/v1" + p, {
      ...o,
      headers: {
        "Content-Type": "application/json",
        ...(t ? { Authorization: "Bearer " + t } : {}),
      },
    }),
    j = await r.json().catch(() => ({}));
  if (!r.ok)
    throw Object.assign(new Error(j.error || j.message || `HTTP ${r.status}`), {
      status: r.status,
      details: j.details,
    });
  return j;
}
export function nav(active) {
  const links = [
      ["index.html", "Features"],
      ["register.html", "Register"],
      ["autopilot.html", "Autopilot"],
      ["topology.html", "Topology canvas"],
      ["timetable.html", "Timetable"],
      ["seating.html", "Exam seating"],
      ["learner/", "Learner app"],
    ],
    u = me();
  const h = document.createElement("header");
  h.innerHTML = `<div><h1>Virtual Technology Lab <small>batch 3</small></h1><nav class="top">${links.map(([h2, t]) => `<a href="${h2}" ${h2 === active ? 'aria-current="page"' : ""}>${t}</a>`).join("")}</nav></div><div id="who">${u ? `${esc(u.name)} · ${esc(u.role)} <button class="sec" id="signout">Sign out</button>` : '<a href="index.html">Sign in</a>'}</div>`;
  document.body.prepend(h);
  const o = $("#signout");
  if (o)
    o.onclick = () => {
      setToken(null);
      location.href = "index.html";
    };
}
export const needLogin = () => {
  if (!getToken()) {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div class="card"><p>Please <a href="index.html">sign in</a> first.</p></div>',
    );
    return false;
  }
  return true;
};
