// Common navigation shell, injected by the gateway into VBL and VTL HTML pages (neither app's files are modified).
// One floating control (bottom-right, same spot and style as the portal's own floating chip), no globals except a re-entrancy guard, no layout changes to the host page.
(() => {
  if (window.__mauShell) return;
  window.__mauShell = true;
  const K = { vbl: "vbl.token", vtl: "vtl-token" },
    API = "/api/v1/integration";
  const get = (k) => {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  };
  const set = (k) => {
    try {
      sessionStorage.removeItem(k);
    } catch {
      /* blocked */
    }
  };
  const h = (tag, attrs = {}, text) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    return e;
  };
  const root = h("div", {
    class: "mau-shell-root",
    role: "navigation",
    "aria-label": "MAU platform",
  });
  const btn = h(
      "button",
      { class: "mau-fab", type: "button", "aria-haspopup": "true", "aria-expanded": "false" },
      "MAU Platform",
    ),
    badge = h("span", { class: "mau-fab-badge", hidden: "" }, "0");
  btn.append(badge);
  const menu = h("div", { class: "mau-fab-menu", hidden: "" });
  root.append(menu, btn);
  const here = location.pathname.startsWith("/vtl") ? "vtl" : "vbl";
  async function build() {
    menu.replaceChildren();
    const tok = get(K.vbl);
    const who = h(
      "div",
      { class: "who" },
      tok ? "Signed in (single sign-on)" : "Not signed in on the platform",
    );
    menu.append(who);
    menu.append(h("a", { href: "/platform/" }, "MAU platform home"));
    menu.append(h("a", { href: "/platform/help.html" }, "Help")); // INT-157
    const a1 = h(
      "a",
      { href: "/app" },
      "Virtual Business Lab" + (here === "vbl" ? " (current)" : ""),
    );
    menu.append(a1);
    const a2 = h(
      "a",
      {
        href: get(K.vtl) ? "/vtl/" : "/platform/",
        class: get(K.vtl) ? "" : "off",
        title: get(K.vtl) ? "" : "Sign in on the platform home to enable",
      },
      "Virtual Technology Lab" + (here === "vtl" ? " (current)" : ""),
    );
    menu.append(a2);
    if (tok) {
      const out = h("button", { type: "button" }, "Sign out of both labs");
      out.addEventListener("click", async () => {
        const hd = { Authorization: `Bearer ${tok}` };
        if (get(K.vtl)) hd["X-VTL-Token"] = get(K.vtl);
        try {
          await fetch(`${API}/auth/logout`, { method: "POST", headers: hd });
        } catch {
          /* offline */
        }
        set(K.vbl);
        set(K.vtl);
        location.assign("/platform/");
      });
      menu.append(out);
    }
  }
  async function notes() {
    const tok = get(K.vbl);
    if (!tok) return;
    try {
      const r = await fetch(`${API}/data/notification?limit=50`, {
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (!r.ok) return;
      const n = (await r.json()).items.length;
      badge.textContent = String(n);
      badge.hidden = n === 0;
      btn.setAttribute("aria-label", `MAU platform menu, ${n} notifications`);
    } catch {
      /* ignore */
    }
  }
  btn.addEventListener("click", async () => {
    const open = menu.hidden;
    if (open) await build();
    menu.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !menu.hidden) {
      menu.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      btn.focus();
    }
  });
  document.addEventListener("click", (e) => {
    if (!root.contains(e.target)) {
      menu.hidden = true;
      btn.setAttribute("aria-expanded", "false");
    }
  });
  // Session-expiry warning with one-click renew (INT-146). Uses /auth/session expiry fields; renew uses /auth/refresh and stores the new tokens under the same keys.
  const warn = h("div", { class: "mau-expiry", role: "alert", hidden: "" }),
    warnText = h("span"),
    renew = h("button", { type: "button" }, "Renew session");
  warn.append(warnText, renew);
  const setTok = (k, v) => {
    try {
      v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v);
    } catch {
      /* blocked */
    }
  };
  async function expiry() {
    const tok = get(K.vbl);
    if (!tok) return warn.setAttribute("hidden", "");
    try {
      const hd = { Authorization: `Bearer ${tok}` };
      if (get(K.vtl)) hd["X-VTL-Token"] = get(K.vtl);
      const r = await fetch(`${API}/auth/session`, { headers: hd });
      if (!r.ok) return;
      const s = await r.json(),
        ends = Math.min(...[s.vbl_expires_at, s.vtl_expires_at].filter(Boolean).map(Date.parse)),
        mins = Math.ceil((ends - Date.now()) / 60000);
      if (Number.isFinite(mins) && mins <= 5) {
        warnText.textContent =
          mins > 0
            ? `Your session ends in about ${mins} minute${mins === 1 ? "" : "s"}.`
            : "Your session has ended.";
        warn.removeAttribute("hidden");
      } else warn.setAttribute("hidden", "");
    } catch {
      /* offline: try again next tick */
    }
  }
  renew.addEventListener("click", async () => {
    const tok = get(K.vbl);
    if (!tok) return;
    renew.disabled = true;
    try {
      const r = await fetch(`${API}/auth/refresh`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (r.ok) {
        const s = await r.json();
        setTok(K.vbl, s.vbl.token);
        setTok(K.vtl, s.vtl.access ? s.vtl.token : null);
        warn.setAttribute("hidden", "");
      } else warnText.textContent = "Could not renew. Sign in again from the platform home.";
    } catch {
      warnText.textContent = "Could not renew. Check your connection.";
    } finally {
      renew.disabled = false;
    }
  });
  const mount = () => {
    document.body.append(root, warn);
    notes();
    expiry();
    setInterval(notes, 60000);
    setInterval(expiry, 30000);
  };
  document.body ? mount() : document.addEventListener("DOMContentLoaded", mount);
})();
