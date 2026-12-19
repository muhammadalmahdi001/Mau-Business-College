// Batch 41: the screens for the rows that were blocked on missing routes. Routes are in api/routes_batch41.py; every rule is enforced on the server,
// these screens ask and show what it says.
//   /forgot-password, /reset-password      FE-AUTH-13 (public)
//   /admin/config, /admin/audit             FE-ADM-05, FE-ADM-07
//   /quality                                FE-ASM-05 (sampling; moderation and appeals live in the institution registers)
//   /c/:cid/calendar, /structure, /reports, /deadlines, /tools   FE-CO-09, FE-CO-06/10, FE-ANL-04 + FE-ACC-13, FE-DASH-02, CRM/warehouse/project/search actions
import { html } from "./html.js";
import {
  pageHeader,
  table,
  notice,
  stat,
  amount,
  field,
  statusBadge,
  can,
  dateRange,
} from "./components.js";
import { onSubmit, toast, confirmAction } from "./dom.js";
import { label, date, today, dateTime } from "./format.js";
import { panelForm, mountForm } from "./forms.js";
import { signoffPanel, wireSignoff } from "./view-batch46.js";

const enc = encodeURIComponent;
const base = (c) => `/companies/${enc(c.id)}`;
const addDays = (iso, n) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// ---- pure helpers (the Node tests import these) --------------------------------------------------------------------------------------------
// "100000, 5" per line = up to 100000 at 5%; "rest, 8" (or "-, 8") = everything above. Money is typed in major units, sent in minor units.
export function parseTiers(text, digits = 2) {
  const out = [];
  String(text || "")
    .split(/\r?\n/)
    .map((l, i) => [i + 1, l.trim()])
    .filter(([, l]) => l)
    .forEach(([n, l]) => {
      const p = l.split(/\s*,\s*/);
      if (p.length !== 2)
        throw new Error(
          `Line ${n}: write the upper limit and the percentage, for example 100000, 5`,
        );
      const open = /^(rest|-|none)$/i.test(p[0]);
      const lim = open ? null : Number(p[0].replace(/\s/g, ""));
      const rate = Number(p[1].replace("%", ""));
      if (!open && (!Number.isFinite(lim) || lim <= 0))
        throw new Error(
          `Line ${n}: the upper limit must be a positive amount, or "rest" for the last tier`,
        );
      if (!Number.isFinite(rate) || rate < 0 || rate > 100)
        throw new Error(`Line ${n}: the percentage must be between 0 and 100`);
      out.push({ up_to_minor: open ? null : Math.round(lim * 10 ** digits), rate_pct: rate });
    });
  if (!out.length) throw new Error("Enter at least one tier.");
  if (out.slice(0, -1).some((t) => t.up_to_minor === null))
    throw new Error('Only the last tier can be "rest".');
  return out;
}

// Anything the server returns that has no dedicated layout: objects become lists of facts, arrays of objects become tables, *_minor fields become money.
export function renderData(v, currency = "KES", key = "") {
  if (v === null || v === undefined || v === "") return html`<span class="muted">none</span>`;
  if (typeof v === "number" && /_minor$/.test(key)) return amount(v, currency);
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) {
    if (!v.length) return html`<span class="muted">none</span>`;
    if (v.every((x) => x && typeof x === "object" && !Array.isArray(x))) {
      const cols = [...new Set(v.flatMap((x) => Object.keys(x)))]
        .filter((k) => v.some((x) => typeof x[k] !== "object" || x[k] === null))
        .slice(0, 8);
      return table({
        caption: label(key || "rows"),
        rows: v,
        columns: cols.map((k, i) => ({
          label: label(k.replace(/_minor$/, "")),
          rowHeader: i === 0,
          num: /_minor$/.test(k),
          render: (r) => renderData(r[k], currency, k),
        })),
      });
    }
    return v.map((x) => String(x)).join(", ");
  }
  if (typeof v === "object")
    return html`<dl class="facts">
      ${Object.entries(v).map(
        ([k, x]) =>
          html`<div>
            <dt>${label(k.replace(/_minor$/, ""))}</dt>
            <dd>${renderData(x, currency, k)}</dd>
          </div>`,
      )}
    </dl>`;
  return String(v);
}

const guard = (me, perm) => {
  if (!can(me, perm))
    throw Object.assign(new Error("forbidden"), {
      status: 403,
      detail: "Your role cannot open this page.",
    });
}; // the server decides too
const result = (id) => html`<div id="${id}" class="result" aria-live="polite" tabindex="-1"></div>`;
const show = (root, id, node) => {
  const el = root.querySelector("#" + id);
  el.innerHTML = html`${node}`.toString();
  el.focus();
};

// ============================================================================================ FE-AUTH-13
export async function forgotPassword(ctx) {
  return {
    title: "Forgot password",
    bare: true,
    body: html`<div class="login">
      <div class="login-card">
        <h1 id="page-title" tabindex="-1">Reset your password</h1>
        <p class="sub">
          Enter the email address of your account. If it belongs to an active account, we send a
          link that works once for 30 minutes.
        </p>
        <form id="forgot-form" novalidate>
          ${field({
            id: "email",
            label: "Email",
            type: "email",
            required: true,
            attrs: ' autocomplete="username" autocapitalize="none" spellcheck="false"',
          })} <button class="btn btn-primary" type="submit">Send the link</button>
        </form>
        <div id="sent" aria-live="polite"></div>
        <p><a href="#/login">Back to sign in</a></p>
      </div>
    </div>`,
    mount(root) {
      onSubmit(root, "#forgot-form", async (d) => {
        if (!d.email || !d.email.includes("@"))
          throw new Error("Enter the email address of your account.");
        try {
          await ctx.api.request("POST", "/auth/forgot-password", {
            body: { email: d.email },
            auth: false,
          });
        } catch (e) {
          if (e.status === 429)
            throw new Error("Too many requests. Wait a minute, then try again.");
          throw e;
        }
        root.querySelector("#sent").innerHTML = html`${notice(
          "info",
          "If that address belongs to an active account, a message with a reset link is on its way. It can take a few minutes; check spam too. Asking again cancels the earlier link.",
        )}`.toString();
      });
    },
  };
}

export async function resetPassword(ctx) {
  const token = ctx.query.token || "";
  return {
    title: "Choose a new password",
    bare: true,
    body: html`<div class="login">
      <div class="login-card">
        <h1 id="page-title" tabindex="-1">Choose a new password</h1>
        ${token
          ? html`<form id="reset-form" novalidate>
                ${field({
                  id: "pw",
                  label: "New password",
                  type: "password",
                  required: true,
                  hint: "At least 12 characters, with upper and lower case letters and a digit.",
                  attrs: ' autocomplete="new-password"',
                })}
                ${field({
                  id: "pw2",
                  label: "Type it again",
                  type: "password",
                  required: true,
                  attrs: ' autocomplete="new-password"',
                })}
                <button class="btn btn-primary" type="submit">Change password</button>
              </form>
              <p class="hint">
                This signs you out everywhere. If you use an authenticator app, you will still need
                its code to sign in.
              </p>`
          : notice(
              "error",
              "This page needs the link from the reset email. Open that link, or ask for a new one.",
            )}
        <p>
          <a href="#/forgot-password">Ask for a new link</a> &middot;
          <a href="#/login">Back to sign in</a>
        </p>
      </div>
    </div>`,
    mount(root) {
      onSubmit(root, "#reset-form", async (d) => {
        if (d.pw !== d.pw2) throw new Error("The two passwords are not the same.");
        try {
          await ctx.api.request("POST", "/auth/reset-password", {
            body: { token, new_password: d.pw },
            auth: false,
          });
        } catch (e) {
          if (e.status === 422 && /reset link/i.test(e.detail || ""))
            throw new Error("This link has been used or has expired. Ask for a new one.");
          if (e.status === 429)
            throw new Error("Too many attempts. Wait a minute, then try again.");
          throw e;
        }
        ctx.nav("#/login?reason=reset");
      });
    },
  };
}

// ============================================================================================ FE-ADM-05
function parseValue(text) {
  const t = String(text).trim();
  if (t === "true" || t === "false") return t === "true";
  if (/^-?\d+$/.test(t)) return Number(t);
  return t;
}

export async function systemConfig(ctx) {
  const { api, me } = ctx;
  guard(me, "user.manage");
  const [cfg, flags, keys, errs, lim] = await Promise.all([
    api.get("/admin/config"),
    api.get("/admin/flags"),
    api.get("/admin/api-keys"),
    api.get("/admin/errors"),
    api.get("/admin/rate-limits"),
  ]);
  return {
    title: "System configuration",
    body: html`${pageHeader("System configuration", {
        sub: "Settings of your institution, feature flags, API keys and the error log.",
        actions: html`<a class="btn" href="#/admin/system">System administration</a>`,
      })}
      <section class="panel" aria-labelledby="h-cfg">
        <h2 id="h-cfg">Configuration values</h2>
        ${table({
          caption: "Configuration",
          rows: cfg.items,
          emptyText: "Nothing is set; defaults apply.",
          columns: [
            { label: "Area", rowHeader: true, render: (i) => label(i.namespace) },
            { label: "Key", key: "key" },
            { label: "Value", render: (i) => String(i.value) },
          ],
        })}
        <form id="cfg-form" novalidate class="inline-form">
          <h3>Set a value</h3>
          ${field({
            id: "namespace",
            label: "Area",
            type: "select",
            required: true,
            options: ["ai", "notification", "system", "environment"].map((v) => ({
              value: v,
              label: label(v),
            })),
          })}
          ${field({
            id: "key",
            label: "Key",
            required: true,
            hint: "Lower case letters, digits, dots and underscores.",
          })}
          ${field({
            id: "value",
            label: "Value",
            required: true,
            hint: "true or false, a whole number, or text. Keys named like a secret are hidden afterwards.",
          })}
          <button class="btn btn-primary" type="submit">Save value</button>
        </form>
      </section>
      <section class="panel" aria-labelledby="h-fl">
        <h2 id="h-fl">Feature flags</h2>
        ${table({
          caption: "Feature flags",
          rows: flags.items,
          emptyText: "No flags yet.",
          columns: [
            { label: "Flag", rowHeader: true, key: "name" },
            { label: "State", render: (f) => statusBadge(f.enabled ? "ACTIVE" : "INACTIVE") },
            { label: "Rollout", num: true, render: (f) => f.rollout_pct + "%" },
          ],
        })}
        <form id="flag-form" novalidate class="inline-form">
          <h3>Create or change a flag</h3>
          ${field({
            id: "name",
            label: "Name",
            required: true,
            hint: "Lower case letters, digits and underscores.",
          })}
          ${field({
            id: "enabled",
            label: "State",
            type: "select",
            required: true,
            options: [
              { value: "true", label: "On" },
              { value: "false", label: "Off" },
            ],
          })}
          ${field({
            id: "rollout_pct",
            label: "Rollout %",
            type: "number",
            value: "100",
            hint: "0 to 100. People are placed in or out by a stable hash, so the same person always gets the same answer.",
          })}
          <button class="btn btn-primary" type="submit">Save flag</button>
        </form>
      </section>
      <section class="panel" aria-labelledby="h-key">
        <h2 id="h-key">API keys</h2>
        ${table({
          caption: "API keys",
          rows: keys.items,
          emptyText: "No keys.",
          columns: [
            { label: "Name", rowHeader: true, key: "name" },
            { label: "Scopes", render: (k) => (k.scopes || []).join(", ") },
            { label: "Expires", render: (k) => (k.expires_at ? date(k.expires_at) : "never") },
            {
              label: "State",
              render: (k) => (k.revoked_at ? statusBadge("REVOKED") : statusBadge("ACTIVE")),
            },
            {
              label: "",
              render: (k) =>
                k.revoked_at
                  ? ""
                  : html`<button class="btn" type="button" data-revoke="${k.id}">Revoke</button>`,
            },
          ],
        })}
        <form id="key-form" novalidate class="inline-form">
          <h3>Create a key</h3>
          ${field({ id: "name", label: "Name", required: true })}
          ${field({
            id: "scopes",
            label: "Scopes",
            required: true,
            hint: "Separate with commas, for example analytics:read, student:read.",
          })}
          ${field({
            id: "expires_in_days",
            label: "Expires after (days)",
            type: "number",
            hint: "Leave empty for no expiry.",
          })}
          <button class="btn btn-primary" type="submit">Create key</button>
        </form>
        ${result("key-result")}
      </section>
      <section class="panel" aria-labelledby="h-er">
        <h2 id="h-er">Error log</h2>
        <dl class="stats">
          ${(errs.summary || []).map((s) =>
            stat(label(s.source || s.component || "errors"), s.n),
          )}${(errs.summary || []).length ? "" : stat("Open errors", 0)}
        </dl>
        ${table({
          caption: "Open errors",
          rows: errs.items,
          emptyText: "No open errors.",
          columns: [
            { label: "When", render: (e) => dateTime(e.created_at) },
            { label: "Where", key: "source" },
            { label: "What", render: (e) => e.message || "" },
            {
              label: "",
              render: (e) =>
                html`<button class="btn" type="button" data-resolve="${e.id}">
                  Mark resolved
                </button>`,
            },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-rl">
        <h2 id="h-rl">Request limits</h2>
        <p class="hint">${lim.note}</p>
        <dl class="stats">
          ${stat("Window", lim.window_seconds + " s")}${stat("Per person", lim.per_user)}${stat(
            "Per API key",
            lim.per_api_key,
          )}${stat("Sign-in per address", lim.login_per_ip)}${stat(
            "Reset per address",
            lim.reset_per_ip,
          )}
        </dl>
      </section>`,
    mount(root) {
      const again = () => ctx.nav("#/admin/config?r=" + Date.now());
      onSubmit(root, "#cfg-form", async (d) => {
        await api.put(`/admin/config/${enc(d.namespace)}/${enc(d.key)}`, {
          value: parseValue(d.value),
        });
        toast("Saved.");
        again();
      });
      onSubmit(root, "#flag-form", async (d) => {
        await api.put(`/admin/flags/${enc(d.name)}`, {
          enabled: d.enabled === "true",
          rollout_pct: d.rollout_pct === "" ? 100 : Number(d.rollout_pct),
        });
        toast("Flag saved.");
        again();
      });
      onSubmit(root, "#key-form", async (d) => {
        const body = {
          name: d.name,
          scopes: d.scopes
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        };
        if (d.expires_in_days) body.expires_in_days = Number(d.expires_in_days);
        const k = await api.post("/admin/api-keys", body);
        show(
          root,
          "key-result",
          notice("info", html`Copy this key now; it is not shown again: <code>${k.secret}</code>`),
        );
      });
      root.addEventListener("click", async (ev) => {
        const r = ev.target.closest("[data-revoke]"),
          e = ev.target.closest("[data-resolve]");
        try {
          if (
            r &&
            (await confirmAction("Revoke this key? Anything using it stops working.", {
              confirmText: "Revoke",
            }))
          ) {
            await api.post(`/admin/api-keys/${enc(r.dataset.revoke)}/revoke`);
            toast("Key revoked.");
            again();
          }
          if (e) {
            await api.post(`/admin/errors/${enc(e.dataset.resolve)}/resolve`);
            toast("Marked resolved.");
            again();
          }
        } catch (x) {
          toast(x.detail || x.message, "error");
        }
      });
    },
  };
}

// ============================================================================================ FE-ADM-07
export async function auditExplorer(ctx) {
  const { api, me, query } = ctx;
  guard(me, "audit.read");
  const limit = 50,
    offset = /^\d+$/.test(query.offset || "") ? Number(query.offset) : 0;
  const f = {
    action: query.action || "",
    entity: query.entity || "",
    entity_id: query.entity_id || "",
  };
  const r = await api.get("/audit/events", { ...f, limit, offset });
  const keep = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const href = (o) => `#/admin/audit?${keep}${keep ? "&" : ""}offset=${o}`;
  return {
    title: "Audit explorer",
    body: html`${pageHeader("Audit explorer", {
        sub: "Every recorded action in your institution, newest first. Entries cannot be changed or removed.",
      })}
      <form class="filter" method="get" action="#/admin/audit" id="audit-filter" novalidate>
        ${field({
          id: "action",
          label: "Action",
          value: f.action,
          hint: "For example flag.set or auth.reset_completed",
        })}${field({ id: "entity", label: "Kind of record", value: f.entity })}${field({
          id: "entity_id",
          label: "Record id",
          value: f.entity_id,
        })}
        <button class="btn" type="submit">Filter</button>
        <a class="btn" href="#/admin/audit">Clear</a>
      </form>
      ${table({
        caption: "Audit events",
        rows: r.items,
        emptyText: "No events match.",
        columns: [
          { label: "When", rowHeader: true, render: (e) => dateTime(e.at || e.created_at) },
          { label: "Action", key: "action" },
          {
            label: "Record",
            render: (e) => (e.entity ? `${label(e.entity)} ${e.entity_id || ""}` : ""),
          },
          { label: "By", render: (e) => e.actor_id || "system" },
          { label: "Detail", render: (e) => String(e.detail || "").slice(0, 160) },
        ],
      })}
      <p>
        ${offset
          ? html`<a class="btn" href="${href(Math.max(0, offset - limit))}">Newer</a> `
          : ""}${r.has_more ? html`<a class="btn" href="${href(offset + limit)}">Older</a>` : ""}
      </p>
      <section class="panel" aria-labelledby="h-v">
        <h2 id="h-v">Check the chain</h2>
        <p class="hint">
          Every event is chained to the one before it. This re-checks the whole chain and says
          whether it is intact.
        </p>
        <button class="btn btn-primary" type="button" id="verify">Check now</button>${result(
          "verify-result",
        )}
      </section>`,
    mount(root) {
      root.querySelector("#audit-filter").addEventListener("submit", (ev) => {
        ev.preventDefault();
        const d = Object.fromEntries(new FormData(ev.target));
        const p = new URLSearchParams(Object.entries(d).filter(([, v]) => v)).toString();
        ctx.nav("#/admin/audit" + (p ? "?" + p : ""));
      });
      root.querySelector("#verify").addEventListener("click", async () => {
        try {
          const v = await api.get("/audit/verify");
          show(
            root,
            "verify-result",
            v.intact
              ? notice("info", "The chain is intact.")
              : notice(
                  "error",
                  "The chain does NOT check out. Tell the platform operator now" +
                    (v.first_bad_seq ? ` (first bad entry ${v.first_bad_seq}).` : "."),
                ),
          );
        } catch (e) {
          toast(e.detail || e.message, "error");
        }
      });
    },
  };
}

// ============================================================================================ FE-ASM-05
export async function quality(ctx) {
  const { api, me } = ctx;
  guard(me, "assessment.read_all");
  return {
    title: "Assessment quality",
    body: html`${pageHeader("Assessment quality", {
        sub: "Sample decided work for a second look. Moderation, appeals and re-assessments are kept in the registers.",
      })}
      <section class="panel" aria-labelledby="h-s">
        <h2 id="h-s">Draw a sample</h2>
        <p class="hint">
          The same seed gives the same sample, and work already sampled is never drawn again, so
          batches never overlap.
        </p>
        <form id="sample-form" novalidate class="inline-form">
          ${field({
            id: "sample_kind",
            label: "Sample from",
            type: "select",
            required: true,
            options: [
              { value: "EVIDENCE", label: "Evidence" },
              { value: "ATTEMPT", label: "Scenario attempts" },
            ],
          })}
          ${field({
            id: "pct",
            label: "Share to draw (%)",
            type: "number",
            value: "10",
            required: true,
          })}${field({
            id: "seed",
            label: "Seed",
            type: "number",
            value: "1",
            required: true,
            hint: "Write it down to reproduce the draw.",
          })}
          ${field({
            id: "batch",
            label: "Batch name",
            required: true,
            hint: "For example 2026-T3 moderation",
          })}<button class="btn btn-primary" type="submit">Draw sample</button>
        </form>
        ${result("sample-result")}
      </section>
      <section class="panel" aria-labelledby="h-r">
        <h2 id="h-r">Registers</h2>
        <ul class="plain">
          <li><a href="#/registers?kind=moderation">Moderation records</a></li>
          <li><a href="#/registers?kind=appeal">Appeals</a></li>
          <li><a href="#/registers?kind=reassessment">Re-assessments</a></li>
          <li><a href="#/registers">All institution registers</a></li>
        </ul>
      </section>`,
    mount(root) {
      onSubmit(root, "#sample-form", async (d) => {
        const r = await api.post("/quality/samples", {
          sample_kind: d.sample_kind,
          pct: Number(d.pct),
          seed: Number(d.seed),
          batch: d.batch,
        });
        show(
          root,
          "sample-result",
          r.items.length
            ? html`${notice("info", `${r.items.length} drawn for batch ${d.batch}.`)}
                <ul class="plain">
                  ${r.items.map(
                    (id) => html`<li><a href="#/registers/${enc(id)}">Open sample record</a></li>`,
                  )}
                </ul>`
            : notice("info", "Nothing left to sample: all matching work has been drawn before."),
        );
      });
    },
  };
}

// ============================================================================================ company pages
export async function calendar(ctx) {
  const { api, company: c, query } = ctx,
    P = base(c);
  const from = query.from || today().slice(0, 8) + "01",
    to = query.to || addDays(from, 30);
  const r = await api.get(`${P}/calendar`, { from_date: from, to_date: to });
  return {
    title: "Business calendar",
    company: c,
    tab: "calendar",
    body: html`${pageHeader("Business calendar", {
        sub: "Company events and period ends. Add events in Records.",
      })}
      ${dateRange({
        action: `#/c/${enc(c.id)}/calendar`,
        from,
        to,
        fromName: "from",
        toName: "to",
        label: "Window",
      })}
      ${table({
        caption: "Calendar",
        rows: r.items,
        emptyText: "Nothing in this window.",
        columns: [
          { label: "Date", rowHeader: true, render: (e) => date(e.date) },
          { label: "What", key: "title" },
          { label: "Type", render: (e) => label(e.type || e.category || "") },
        ],
      })}
      <p>
        <button class="btn" type="button" id="sync">
          Turn what is coming in the next 7 days into tasks
        </button>
      </p>
      ${result("sync-result")}`,
    mount(root) {
      root.querySelector("#sync").addEventListener("click", async () => {
        try {
          const s = await api.post(`${P}/calendar/sync-tasks`, { as_of: today(), within_days: 7 });
          show(
            root,
            "sync-result",
            notice(
              "info",
              s.created.length
                ? `${s.created.length} task(s) created.`
                : "No new tasks: everything coming up already has one.",
            ),
          );
        } catch (e) {
          toast(e.detail || e.message, "error");
        }
      });
    },
  };
}

const ORG = [
  ["business_unit", "Business units", "business-units", "range"],
  ["branch", "Branches", "branches", "none"],
  ["cost_centre", "Cost centres", "cost-centres", "range"],
  ["profit_centre", "Profit centres", "profit-centres", "period"],
];

export async function structure(ctx) {
  const { api, company: c, query } = ctx,
    P = base(c);
  const lists = await Promise.all(
    ORG.map(([kind]) => api.listAll(`${P}/records`, { kind }).catch(() => [])),
  );
  const from = query.from || today().slice(0, 4) + "-01-01",
    to = query.to || today(),
    period = query.period || today().slice(0, 7);
  const sel = ORG.find(([kind]) => kind === query.kind),
    id = query.id;
  let rep = null,
    err = null;
  if (sel && id) {
    const qs =
      sel[3] === "range" ? { from_date: from, to_date: to } : sel[3] === "period" ? { period } : {};
    try {
      rep = await api.get(`${P}/org/${sel[2]}/${enc(id)}/report`, qs);
    } catch (e) {
      err = e.detail || e.message;
    }
  }
  return {
    title: "Company structure",
    company: c,
    tab: "structure",
    body: html`${pageHeader("Company structure", {
        sub: "Branches, business units, cost centres and profit centres, and how each is doing.",
      })}
      ${err ? notice("error", err) : ""}
      ${rep
        ? html`<section class="panel" aria-labelledby="h-rep">
            <h2 id="h-rep">${label(sel[0])}: report</h2>
            ${renderData(rep, c.currency)}
            <p><a href="#/c/${enc(c.id)}/structure">Close report</a></p>
          </section>`
        : ""}
      ${ORG.map(
        ([kind, title, , mode], i) =>
          html`<section class="panel" aria-labelledby="h-${kind}">
            <h2 id="h-${kind}">${title}</h2>
            ${table({
              caption: title,
              rows: lists[i],
              emptyText: `No ${title.toLowerCase()} yet. Add them in Records.`,
              columns: [
                { label: "Code", rowHeader: true, render: (r) => r.data.code || "" },
                { label: "Name", render: (r) => r.data.name || "" },
                { label: "Status", render: (r) => statusBadge(r.status) },
                {
                  label: "",
                  render: (r) =>
                    html`<a
                      class="btn"
                      href="#/c/${enc(c.id)}/structure?kind=${kind}&id=${enc(
                        r.id,
                      )}&from=${from}&to=${to}&period=${period}"
                      >${mode === "none" ? "Open report" : "Report"}</a
                    >`,
                },
              ],
            })}
          </section>`,
      )}
      <p class="hint">
        Reports for centres use the window ${date(from)} to ${date(to)} (profit centres use the
        month ${period}); change it in the address: <code>?from=&to=&period=</code>.
      </p>`,
  };
}

export async function deadlines(ctx) {
  const { api, company: c, query } = ctx,
    P = base(c);
  const within = /^\d+$/.test(query.days || "") ? query.days : "14";
  const d = await api.get(`${P}/deadlines`, { as_of: today(), within_days: within });
  const rows = (items) =>
    table({
      caption: "Deadlines",
      rows: items,
      emptyText: "Nothing here.",
      columns: [
        { label: "Due", rowHeader: true, render: (x) => date(x.due) },
        { label: "What", key: "title" },
        { label: "Kind", render: (x) => label(x.kind) },
        { label: "Status", render: (x) => statusBadge(x.status) },
      ],
    });
  return {
    title: "Deadlines",
    company: c,
    tab: "deadlines",
    body: html`${pageHeader("Deadlines and tasks", {
        sub: `What is overdue and what falls due by ${date(d.through)}.`,
      })}
      <section class="panel" aria-labelledby="h-od">
        <h2 id="h-od">Overdue (${d.overdue.length})</h2>
        ${rows(d.overdue)}
      </section>
      <section class="panel" aria-labelledby="h-up">
        <h2 id="h-up">Coming up (${d.upcoming.length})</h2>
        ${rows(d.upcoming)}
        ${d.undated_open_tasks
          ? html`<p class="hint">
              ${d.undated_open_tasks} open task(s) have no due date and are not listed.
            </p>`
          : ""}
      </section>
      <p>
        Look ahead:
        ${[7, 14, 30, 90].map(
          (n) => html`<a href="#/c/${enc(c.id)}/deadlines?days=${n}">${n} days</a> `,
        )}
      </p>`,
  };
}

// Used on the dashboard: one panel across every company the person works in, plus scenario runs that are due.
export async function deadlinesPanel(api) {
  const d = await api.get("/my/deadlines", { as_of: today(), within_days: 14 });
  const items = d.companies
    .flatMap((c) => [
      ...c.overdue.map((x) => ({ ...x, company: c })),
      ...c.upcoming.map((x) => ({ ...x, company: c })),
    ])
    .slice(0, 8);
  return html`<section class="panel" aria-labelledby="h-dl">
    <h2 id="h-dl">
      Deadlines and
      tasks${d.overdue_count
        ? html` <span class="badge badge-danger">${d.overdue_count} overdue</span>`
        : ""}
    </h2>
    ${items.length || d.runs.length
      ? html`<ul class="plain">
          ${items.map(
            (x) =>
              html`<li>
                ${x.overdue ? html`<strong>Overdue</strong> ` : ""}${date(x.due)}: ${x.title}
                <span class="muted">${x.company.name}</span>
                <a href="#/c/${enc(x.company.company_id)}/deadlines">open</a>
              </li>`,
          )}
          ${d.runs.map(
            (r) =>
              html`<li>
                ${r.overdue ? html`<strong>Overdue</strong> ` : ""}${date(r.deadline)}: scenario run
                ${r.scenario_title || r.scenario || ""}
              </li>`,
          )}
        </ul>`
      : html`<p class="hint">Nothing due in the next 14 days.</p>`}
  </section>`;
}

export async function reports(ctx) {
  const { api, me, company: c, query } = ctx,
    P = base(c);
  let signoff = null; // FE-ACC-13: the reviewer sign-off panel, shown with the statement review
  const [saved, scheds] = await Promise.all([
    api.listAll(`${P}/records`, { kind: "saved_report" }).catch(() => []),
    api.listAll(`${P}/records`, { kind: "report_schedule" }).catch(() => []),
  ]);
  const DASH = ["ENTERPRISE", "FINANCIAL", "SALES", "PROCUREMENT", "INVENTORY", "HR"];
  let out = null,
    err = null;
  try {
    if (query.run)
      out = [
        "Saved report",
        await api.get(`${P}/reports/saved/${enc(query.run)}/run`, { today: today() }),
      ];
    else if (query.dash)
      out = [
        label(query.dash) + " dashboard",
        await api.get(`${P}/reports/dashboards/${enc(query.dash)}`, { today: today() }),
      ];
    else if (query.schedules)
      out = [
        "Supporting schedules",
        await api.get(`${P}/reports/supporting-schedules`, { as_at: query.as_at || today() }),
      ];
    else if (query.review) {
      const from = query.from || today().slice(0, 4) + "-01-01",
        to = query.to || today(),
        review = await api.get(`${P}/reports/statement-review`, { from_date: from, to_date: to });
      out = ["Statement review", review];
      signoff = {
        c,
        review,
        from,
        to,
        canReview: can(me, "accounting.manage", "assessment.decide"),
        signoffs: await api
          .listAll(`${P}/reports/statement-review/signoffs`, { to_date: to })
          .catch(() => []),
      };
    }
  } catch (e) {
    err = e.detail || e.message;
  }
  return {
    title: "Reports",
    company: c,
    tab: "reports",
    body: html`${pageHeader("Reports", {
        sub: "Dashboards, your saved report definitions and schedules, and the checks behind the statements.",
        actions: html`<a class="btn btn-primary" href="#/c/${enc(c.id)}/reports/builder"
          >Build a report</a
        >`,
      })}
      ${err ? notice("error", err) : ""}${out
        ? html`<section class="panel" aria-labelledby="h-out">
            <h2 id="h-out">${out[0]}</h2>
            ${renderData(out[1], c.currency)}
          </section>`
        : ""}
      ${signoff ? signoffPanel(signoff) : ""}
      <section class="panel" aria-labelledby="h-d">
        <h2 id="h-d">Dashboards</h2>
        <ul class="inline">
          ${DASH.map(
            (n) =>
              html`<li>
                <a class="btn" href="#/c/${enc(c.id)}/reports?dash=${n}">${label(n)}</a>
              </li>`,
          )}
        </ul>
      </section>
      <section class="panel" aria-labelledby="h-sr">
        <h2 id="h-sr">Saved reports</h2>
        ${table({
          caption: "Saved reports",
          rows: saved,
          emptyText: "No saved reports yet. Use the report builder to make one.",
          columns: [
            { label: "Name", rowHeader: true, render: (r) => r.data.name },
            { label: "Source", render: (r) => label(r.data.source || "") },
            {
              label: "",
              render: (r) =>
                html`<a class="btn" href="#/c/${enc(c.id)}/reports?run=${enc(r.id)}">Run</a>
                  <a class="btn btn-quiet" href="#/c/${enc(c.id)}/reports/builder?edit=${enc(r.id)}"
                    >Edit<span class="sr-only"> ${r.data.name}</span></a
                  >`,
            },
          ],
        })}
        <h3>Schedules</h3>
        ${table({
          caption: "Report schedules",
          rows: scheds,
          emptyText: "No schedules.",
          columns: [
            { label: "Frequency", rowHeader: true, render: (r) => label(r.data.frequency || "") },
            { label: "Next run", render: (r) => date(r.data.next_run) },
            { label: "Status", render: (r) => statusBadge(r.status) },
          ],
        })}
        <p>
          <button class="btn" type="button" id="run-due">
            Run every schedule that is due today
          </button>
        </p>
        ${result("due-result")}
      </section>
      <section class="panel" aria-labelledby="h-chk">
        <h2 id="h-chk">Behind the statements</h2>
        <p>
          <a class="btn" href="#/c/${enc(c.id)}/reports?schedules=1">Supporting schedules</a>
          <a class="btn" href="#/c/${enc(c.id)}/reports?review=1">Statement review checks</a>
        </p>
      </section>`,
    mount(root) {
      if (signoff) wireSignoff(root, api, ctx);
      root.querySelector("#run-due").addEventListener("click", async () => {
        try {
          const r = await api.post(`${P}/reports/schedules/run-due`, { as_of: today() });
          show(
            root,
            "due-result",
            r.items.length
              ? notice("info", `${r.items.length} schedule(s) ran.`)
              : notice("info", "No schedule is due."),
          );
        } catch (e) {
          toast(e.detail || e.message, "error");
        }
      });
    },
  };
}

export async function tools(ctx) {
  const { api, company: c, query } = ctx,
    P = base(c);
  const [pipe, targets, stock] = await Promise.all([
    api.get(`${P}/sales/pipeline`).catch(() => null),
    api
      .get(`${P}/sales/targets`, { period: query.period || today().slice(0, 7) })
      .catch(() => null),
    api.get(`${P}/warehouses/stock`).catch(() => null),
  ]);
  let found = null;
  if (query.q)
    found = await api
      .get(`${P}/search`, { q: query.q })
      .catch((e) => ({ error: e.detail || e.message }));
  return {
    title: "Business tools",
    company: c,
    tab: "tools",
    body: html`${pageHeader("Business tools", {
        sub: "Forecasts, commission, stock by warehouse and a search across what the company holds.",
      })}
      <section class="panel" aria-labelledby="h-q">
        <h2 id="h-q">Search</h2>
        <form id="search-form" novalidate class="inline-form">
          ${field({
            id: "q",
            label: "Search the company",
            value: query.q || "",
            required: true,
          })}<button class="btn" type="submit">Search</button>
        </form>
        ${found ? (found.error ? notice("error", found.error) : renderData(found, c.currency)) : ""}
      </section>
      <section class="panel" aria-labelledby="h-p">
        <h2 id="h-p">Sales pipeline</h2>
        ${pipe ? renderData(pipe, c.currency) : html`<p class="hint">Not available to you.</p>`}
      </section>
      <section class="panel" aria-labelledby="h-t">
        <h2 id="h-t">Targets this month</h2>
        ${targets
          ? renderData(targets, c.currency)
          : html`<p class="hint">Not available to you.</p>`}
      </section>
      <section class="panel" aria-labelledby="h-c">
        <h2 id="h-c">Commission simulator</h2>
        <p class="hint">
          Nothing is posted. One tier per line: the upper limit, then the percentage. Use "rest" for
          the last tier, for example <code>100000, 5</code> then <code>rest, 8</code>.
        </p>
        <form id="comm-form" novalidate class="inline-form">
          ${field({ id: "sales", label: "Sales", required: true })}${field({
            id: "tiers",
            label: "Tiers",
            type: "textarea",
            required: true,
            value: "100000, 5\nrest, 8",
          })}<button class="btn" type="submit">Calculate</button>
        </form>
        ${result("comm-result")}
      </section>
      <section class="panel" aria-labelledby="h-w">
        <h2 id="h-w">Stock by warehouse</h2>
        ${stock ? renderData(stock, c.currency) : html`<p class="hint">Not available to you.</p>`}
      </section>`,
    mount(root) {
      root.querySelector("#search-form").addEventListener("submit", (ev) => {
        ev.preventDefault();
        ctx.nav(`#/c/${enc(c.id)}/tools?q=${enc(new FormData(ev.target).get("q"))}`);
      });
      onSubmit(root, "#comm-form", async (d) => {
        const sales = Number(String(d.sales).replace(/,/g, ""));
        if (!Number.isFinite(sales) || sales < 0)
          throw new Error("Enter the sales amount as a number.");
        const digits = c.currency === "UGX" || c.currency === "RWF" || c.currency === "JPY" ? 0 : 2;
        const r = await api.post(`${P}/sales/commission-simulation`, {
          sales_minor: Math.round(sales * 10 ** digits),
          tiers: parseTiers(d.tiers, digits),
        });
        show(root, "comm-result", renderData(r, c.currency));
      });
    },
  };
}
