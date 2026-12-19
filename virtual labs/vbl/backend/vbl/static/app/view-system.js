// Batch 38: system administration screens over routes that already existed: security (events, MFA policy, MFA reset), role matrix,
// email, system health, portal integration, webhooks, AI review and budget, LMS gradebooks, scenario library.
import { html, raw, esc } from "./html.js";
import { pageHeader, table, notice, statusBadge, stat, can } from "./components.js";
import { onSubmit, toast, confirmAction, saveBlob } from "./dom.js";
import { dateTime, label } from "./format.js";
import { panelForm, mountForm, wireActions } from "./forms.js";
import { killSwitchPanel, wireKillSwitch } from "./view-batch46.js";
import {
  lmsLinkPanel,
  unlinkButton,
  credentialPanel,
  revokeButton,
  proposalsPanel,
  mountProposals,
} from "./view-batch43.js";

const enc = encodeURIComponent;
const ROLES = ["student", "trainer", "assessor", "qa", "employer_supervisor", "institution_admin"];
const guard = (me, perm) => {
  if (!can(me, perm))
    throw Object.assign(new Error("forbidden"), {
      status: 403,
      detail: "Your role cannot open this page.",
    });
};
const shell = (title, body, mount) => ({ title, nav: "system", body, mount });
const settled = (r) => (r && r.status === "fulfilled" ? r.value : null);
const back = html`<a class="btn btn-quiet" href="#/admin/system">System administration</a>`;
// Buttons carry their data in escaped data- attributes; wireActions reads them back from dataset.
const btn = (text, act, data = {}) =>
  html`<button
    class="btn"
    type="button"
    data-act="${act}"
    ${raw(
      Object.entries(data)
        .map(([k, v]) => ` data-${k}="${esc(v)}"`)
        .join(""),
    )}
  >
    ${text}
  </button>`;
const asArr = (r) => (Array.isArray(r) ? r : r?.items || []);
const unavailable = html`<p class="hint">Not available to your role.</p>`;

// ---- pure helpers (unit tested) ---------------------------------------------------------------------------------------
export function bytesText(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let v = Number(n),
    i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return (i === 0 || v >= 100 ? Math.round(v) : Math.round(v * 10) / 10) + " " + u[i];
}
export function ageText(s) {
  if (s === null || s === undefined) return "none waiting";
  s = Math.max(0, Math.round(Number(s)));
  return s < 60
    ? `${s} s`
    : s < 3600
      ? `${Math.round(s / 60)} min`
      : s < 86400
        ? `${Math.round(s / 3600)} h`
        : `${Math.round(s / 86400)} days`;
}
export const microText = (m) =>
  m === null || m === undefined ? "no limit" : (Number(m) / 1e6).toFixed(2);
export function toMicro(text) {
  const t = String(text || "")
    .trim()
    .replace(/,/g, "");
  if (!/^\d+(\.\d{1,6})?$/.test(t))
    throw new Error("Enter the monthly limit as a number, for example 50 or 12.50.");
  return Math.round(Number(t) * 1e6);
}
// roles: {role: [permissions]}, overrides: [{role, permission, effect}] -> one row per permission with a cell per role.
export function permissionMatrix(roles, perms, overrides = []) {
  const names = Object.keys(roles || {}).sort(),
    ov = new Map(
      (overrides || []).map((o) => [
        `${o.role}|${o.permission}`,
        String(o.effect || "").toUpperCase(),
      ]),
    );
  const rows = (perms || []).map((p) => ({
    permission: p,
    cells: names.map((r) => ({
      role: r,
      has: (roles[r] || []).includes(p),
      changed: ov.get(`${r}|${p}`) || "",
    })),
  }));
  return { roles: names, rows };
}
export const attentionText = (a) =>
  typeof a === "string"
    ? a
    : a && (a.message || a.detail || a.text)
      ? String(a.message || a.detail || a.text)
      : JSON.stringify(a);

const tile = (id, title, body, link) =>
  html`<section class="panel" aria-labelledby="${id}">
    <h2 id="${id}">${title}</h2>
    ${body}${link ? html`<p><a href="${link[0]}">${link[1]}</a></p>` : ""}
  </section>`;

// ---- hub and system health (FE-DASH-09, FE-ADM-09) --------------------------------------------------------------------
export async function hub(ctx) {
  const { api, me } = ctx;
  guard(me, "user.manage");
  const platform = can(me, "integration.platform");
  const [st, wh, em, ai, ig, po] = (
    await Promise.allSettled([
      api.get("/storage/usage"),
      api.get("/webhooks/health"),
      api.get("/email/stats"),
      api.get("/ai/usage"),
      platform ? Promise.resolve(null) : api.get("/integration/v1/dashboard"),
      platform ? api.get("/platform/integration/overview") : Promise.resolve(null),
    ])
  ).map(settled);
  const pct = st && st.quota_bytes ? Math.round((st.used_bytes / st.quota_bytes) * 100) : null;
  const tiles = [
    tile(
      "h-st",
      "Storage",
      st
        ? html`<dl class="stats">
            ${stat("Files", st.files)}${stat(
              "Used",
              bytesText(st.used_bytes),
              pct === null ? "" : `${pct}% of the quota`,
            )}${stat("Quota", bytesText(st.quota_bytes))}${stat("Kept in", label(st.backend))}
          </dl>`
        : unavailable,
    ),
    tile(
      "h-wh",
      "Webhooks",
      wh
        ? html`<dl class="stats">
              ${stat("Subscriptions", wh.subscriptions)}${stat(
                "Waiting",
                wh.pending,
                `oldest ${ageText(wh.pending ? wh.oldest_pending_age_s : null)}`,
              )}${stat("Delivered", wh.delivered)}${stat("Dead", wh.dead)}
            </dl>
            ${(wh.disabled || []).length
              ? notice(
                  "error",
                  `${wh.disabled.length} subscription(s) switched off after repeated failures.`,
                )
              : ""}`
        : unavailable,
      ["#/admin/webhooks", "Manage webhooks"],
    ),
    tile(
      "h-em",
      "Email",
      em
        ? html`<dl class="stats">
            ${stat(
              "Queued",
              (em.by_status || {}).QUEUED || 0,
              `oldest ${ageText(em.oldest_queued_age_s)}`,
            )}${stat("Sent", (em.by_status || {}).SENT || 0)}${stat(
              "Failed",
              (em.by_status || {}).FAILED || 0,
            )}${stat("Suppressed addresses", em.suppressed)}
          </dl>`
        : unavailable,
      ["#/admin/email", "Email settings and outbox"],
    ),
    tile(
      "h-ai",
      "AI use this month",
      ai
        ? html`<dl class="stats">
            ${stat("AI answers", ai.ai_turns)}${stat("Held for review", ai.pending_reviews)}${stat(
              "Cost",
              microText(ai.cost_micro),
            )}${stat("Budget", label((ai.budget || {}).state || ""))}
          </dl>`
        : unavailable,
      ["#/admin/ai", "AI review and budget"],
    ),
  ];
  if (ig)
    tiles.push(
      tile(
        "h-ig",
        "Portal sync",
        html`<p>${statusBadge(ig.health)}</p>
          <dl class="stats">
            ${stat("Oldest waiting", ageText(ig.oldestPendingAgeSeconds))}${stat(
              "Active credentials",
              ig.activeCredentials,
            )}${stat("Students mapped", (ig.mappings || {}).students || 0)}${stat(
              "Units mapped",
              (ig.mappings || {}).units || 0,
            )}
          </dl>`,
        ["#/admin/integration", "Portal sync details"],
      ),
    );
  if (po)
    tiles.push(
      tile(
        "h-po",
        "Platform integration",
        html`<p>${statusBadge(po.health)} Key source: ${po.keySource}</p>
          ${(po.attention || []).length
            ? html`<ul class="plain">
                ${po.attention.map((a) => html`<li>${attentionText(a)}</li>`)}
              </ul>`
            : html`<p class="hint">Nothing needs attention.</p>`}
          ${table({
            caption: "Institutions",
            rows: po.institutions || [],
            columns: [
              { label: "Institution", rowHeader: true, key: "name" },
              { label: "Students", num: true, key: "students" },
              { label: "Units", num: true, key: "units" },
              { label: "Webhooks", num: true, key: "webhooks" },
            ],
          })}`,
      ),
    );
  const links = [
    ["#/admin/config", "Configuration, feature flags and error log"],
    ["#/admin/api-keys", "API keys: create, rotate and revoke"],
    ["#/admin/audit", "Audit explorer"],
    ["#/admin/roster", "Student roster from the SIS"],
    ["#/admin/security", "Security: sign-in events, MFA policy, reset MFA"],
    ["#/admin/roles", "Roles and permissions"],
    ["#/admin/lms", "LMS gradebook links"],
    ["#/admin/lms/grades", "LMS grades: import and reconcile"],
    ["#/admin/roster-sync", "Scheduled roster sync"],
    [
      "#/admin/connections",
      "Outside connections: model, sign-in, LMS, roster, Zoom, ISBN, payments",
    ],
    ["#/admin/oneroster", "Roster pull from OneRoster"],
    ["#/admin/lti", "LMS launch and grade return (LTI)"],
    ["#/library/fines", "Library fines and fine policy"],
    ["#/admin/curriculum/references", "Verified official references"],
    ["#/admin/curriculum/rubric-map", "Portal rubric map"],
    ["#/admin/backups", "Backups and stored files"],
    ["#/admin/platform-tools", "Platform tools: scenario use, dead letters, storage quota"],
    ["#/library/catalogue", "Library catalogue import and reading lists"],
    ["#/admin/security-ops", "Security operations: alerts, secrets, upload scans"],
    ["#/admin/ai-governance", "AI governance: prompts, evaluation, memory"],
    ["#/privacy", "Privacy: consent, exports, erasure, retention"],
    ["#/scenarios/library", "Scenario library"],
    ["#/admin/users", "Users"],
  ];
  return shell(
    "System administration",
    html`${pageHeader("System administration", {
        sub: "Health of the services around the Lab. Each box links to its settings.",
      })}
      <div class="grid">${tiles}</div>
      <section class="panel" aria-labelledby="h-links">
        <h2 id="h-links">Administration pages</h2>
        <ul class="plain">
          ${links.map(([h, t]) => html`<li><a href="${h}">${t}</a></li>`)}
        </ul>
      </section>`,
  );
}

// ---- security (FE-AUTH-14, 15, 16) ------------------------------------------------------------------------------------
export async function security(ctx) {
  const { api, me, query } = ctx;
  guard(me, "user.manage");
  const kind = query?.kind || "";
  const [policy, events, users] = await Promise.all([
    api.get("/security/mfa-policy"),
    api.get("/security/events", { kind }),
    api.get("/users", { limit: 200 }),
  ]);
  const floor = policy.deployment_floor || [],
    req = policy.required_roles || [];
  const kinds = [...new Set((await api.get("/security/events")).map((e) => e.kind))].sort();
  const names = new Map((users.items || []).map((u) => [u.id, u.name || u.email]));
  return shell(
    "Security administration",
    html`${pageHeader("Security administration", {
        sub: "Who must use a second sign-in step, and what the Lab noticed.",
        actions: back,
      })}
      <section class="panel" aria-labelledby="h-pol">
        <h2 id="h-pol">Who must use MFA</h2>
        <form id="pol" class="stack" novalidate>
          <fieldset>
            <legend>Roles that must set up multi-factor sign-in</legend>
            ${ROLES.map(
              (r) =>
                html`<div class="check">
                  <input
                    type="checkbox"
                    id="pol-${r}"
                    name="${r}"
                    value="${r}"
                    ${req.includes(r) || floor.includes(r) ? html` checked` : ""}${floor.includes(r)
                      ? html` disabled`
                      : ""}
                  /><label for="pol-${r}"
                    >${label(r)}${floor.includes(r) ? " (required by the deployment)" : ""}</label
                  >
                </div>`,
            )}
          </fieldset>
          <p class="hint">
            People in a chosen role who have not set up MFA can only reach the set-up page at their
            next sign-in.
          </p>
          <div class="actions">
            <button class="btn btn-primary" type="submit">Save policy</button>
          </div>
        </form>
      </section>
      <section class="panel" aria-labelledby="h-rst">
        <h2 id="h-rst">Reset someone's MFA</h2>
        <form id="rst" class="stack" novalidate>
          <div class="field">
            <label for="rst-user">Person<span class="req"> (required)</span></label>
            <select id="rst-user" name="user_id" required>
              <option value="">Choose a person</option>
              ${(users.items || []).map(
                (u) => html`<option value="${u.id}">${u.name} (${u.email})</option>`,
              )}
            </select>
            <p class="hint">
              Use this when someone has lost their device. They will have to set MFA up again.
            </p>
          </div>
          <div class="actions"><button class="btn btn-danger" type="submit">Reset MFA</button></div>
        </form>
      </section>
      <section class="panel" aria-labelledby="h-ev">
        <h2 id="h-ev">Security events</h2>
        <form class="inline" method="get" action="#/admin/security">
          <label for="ev-kind">Show</label
          ><select id="ev-kind" name="kind">
            <option value="">All events</option>
            ${kinds.map(
              (k) =>
                html`<option value="${k}" ${k === kind ? html` selected` : ""}>
                  ${label(k)}
                </option>`,
            )}</select
          ><button class="btn" type="submit">Filter</button>
        </form>
        ${table({
          caption: "Security events",
          rows: events,
          emptyText: "No security events recorded.",
          columns: [
            { label: "When", rowHeader: true, render: (e) => dateTime(e.created_at) },
            { label: "Event", render: (e) => label(e.kind) },
            { label: "Person", render: (e) => names.get(e.user_id) || e.user_id || "" },
            { label: "Detail", key: "detail" },
          ],
        })}
      </section>`,
    (root) => {
      onSubmit(root, "#pol", async (d) => {
        const roles = ROLES.filter((r) => d[r] && !floor.includes(r));
        await api.put("/security/mfa-policy", { roles });
        toast("MFA policy saved.");
        ctx.refresh();
      });
      onSubmit(root, "#rst", async (d) => {
        if (!d.user_id) throw new Error("Choose a person first.");
        if (
          !(await confirmAction(
            "Remove this person's MFA set-up? They must enrol again at their next sign-in.",
            { confirmText: "Reset MFA" },
          ))
        )
          return;
        await api.post(`/security/mfa/${enc(d.user_id)}/reset`, {});
        toast("MFA reset.");
        ctx.refresh();
      });
    },
  );
}

// ---- roles and permissions (FE-ADM-02) --------------------------------------------------------------------------------
export async function roles(ctx) {
  const { api, me } = ctx;
  guard(me, "role.read");
  const manage = can(me, "role.manage");
  const [r, perms, ov, hist] = await Promise.all([
    api.get("/roles"),
    api.get("/permissions"),
    api.get("/roles/overrides"),
    api.get("/roles/history"),
  ]);
  const m = permissionMatrix(r, perms, ov);
  const opt = (a) => a.map((x) => ({ value: x, label: label(x) }));
  return shell(
    "Roles and permissions",
    html`${pageHeader("Roles and permissions", {
        sub: "What each role may do at this institution. Changes need a reason and are recorded.",
        actions: back,
      })}
      ${(ov || []).length
        ? html`<section class="panel" aria-labelledby="h-ov">
            <h2 id="h-ov">Changes to the standard setting</h2>
            ${table({
              caption: "Role overrides",
              rows: ov,
              columns: [
                { label: "Role", rowHeader: true, render: (o) => label(o.role) },
                { label: "Permission", key: "permission" },
                {
                  label: "Change",
                  render: (o) =>
                    String(o.effect).toUpperCase() === "GRANT" ? "Added" : "Withheld",
                },
                { label: "Reason", key: "reason" },
                {
                  label: "Action",
                  render: (o) =>
                    manage
                      ? btn("Restore standard", "clear", { role: o.role, perm: o.permission })
                      : "",
                },
              ],
            })}
          </section>`
        : notice("info", "Every role uses the standard setting.")}
      ${manage
        ? panelForm({
            id: "rs",
            title: "Add or withhold a permission",
            submitText: "Save change",
            hint: "Grant adds a permission the role lacks. Withhold removes one it has. Changes that would lock administrators out are refused.",
            fields: [
              {
                name: "role",
                label: "Role",
                type: "select",
                required: true,
                options: opt(m.roles),
              },
              {
                name: "permission",
                label: "Permission",
                type: "select",
                required: true,
                options: opt(perms).map((o) => ({ value: o.value, label: o.value })),
              },
              {
                name: "effect",
                label: "Change",
                type: "select",
                required: true,
                options: [
                  { value: "GRANT", label: "Grant" },
                  { value: "DENY", label: "Withhold" },
                ],
              },
              { name: "reason", label: "Reason", type: "text", required: true },
            ],
            currency: "KES",
          })
        : ""}
      <section class="panel" aria-labelledby="h-mx">
        <h2 id="h-mx">Permission matrix</h2>
        <p class="hint">
          "Yes" means the role has it today. "Changed" marks a difference from the standard setting.
        </p>
        ${table({
          caption: "Permission matrix",
          rows: m.rows,
          columns: [
            { label: "Permission", rowHeader: true, render: (x) => x.permission },
            ...m.roles.map((ro, i) => ({
              label: label(ro),
              render: (x) =>
                (x.cells[i].has ? "Yes" : "\u2013") + (x.cells[i].changed ? " (changed)" : ""),
            })),
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-hi">
        <h2 id="h-hi">History of changes</h2>
        ${table({
          caption: "Role change history",
          rows: hist || [],
          emptyText: "No changes yet.",
          columns: [
            { label: "When", rowHeader: true, render: (h) => dateTime(h.created_at || h.at) },
            { label: "Role", render: (h) => label(h.role) },
            { label: "Permission", key: "permission" },
            { label: "Change", render: (h) => label(h.effect || h.action || "") },
            { label: "Reason", key: "reason" },
          ],
        })}
      </section>`,
    (root) => {
      if (!manage) return;
      mountForm(
        root,
        "#rs",
        [
          { name: "role", label: "Role", required: true },
          { name: "permission", label: "Permission", required: true },
          { name: "effect", label: "Change", required: true },
          { name: "reason", label: "Reason", required: true },
        ],
        "KES",
        async (b) => {
          await api.put(`/roles/${enc(b.role)}/permissions/${enc(b.permission)}`, {
            effect: b.effect,
            reason: b.reason,
          });
          toast("Role updated.");
          ctx.refresh();
        },
      );
      wireActions(
        root,
        {
          clear: async (d) => {
            if (
              !(await confirmAction(
                `Restore the standard setting of ${d.perm} for ${label(d.role)}?`,
                { confirmText: "Restore", danger: false },
              ))
            )
              return false;
            await api.del(
              `/roles/${enc(d.role)}/permissions/${enc(d.perm)}?reason=${enc("restored to standard")}`,
            );
            return "Restored.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  );
}

// ---- email (FE-ADM-08) ------------------------------------------------------------------------------------------------
export async function email(ctx) {
  const { api, me, query } = ctx;
  guard(me, "user.manage");
  const status = query?.status || "";
  const [set, stats, box, sup] = await Promise.all([
    api.get("/email/settings"),
    api.get("/email/stats"),
    api.get("/email/outbox", { status, limit: 100 }),
    api.get("/email/suppressions", { limit: 100 }),
  ]);
  const fields = [
    {
      name: "from_address",
      label: "Sender address",
      type: "text",
      required: true,
      value: set.from_address || "",
    },
    { name: "from_name", label: "Sender name", type: "text", value: set.from_name || "" },
    {
      name: "allowed_domains",
      label: "Domains the Lab may email",
      type: "list",
      required: true,
      value: set.allowed_domains || [],
      hint: "One domain per line. Nothing is ever sent outside these domains.",
    },
    {
      name: "hourly_cap",
      label: "Emails per hour",
      type: "number",
      value: set.hourly_cap ?? 200,
      min: 1,
    },
    {
      name: "enabled",
      label: "Sending switched on",
      type: "bool",
      value: set.enabled === false ? "false" : "true",
    },
  ];
  const by = stats.by_status || {};
  return shell(
    "Email",
    html`${pageHeader("Email", {
        sub: set.configured
          ? `Sending as ${set.from_address}.`
          : "Email is not set up yet. Nothing is sent until it is.",
        actions: back,
      })}
      <dl class="stats">
        ${stat("Queued", by.QUEUED || 0, `oldest ${ageText(stats.oldest_queued_age_s)}`)}${stat(
          "Sent",
          by.SENT || 0,
        )}${stat("Failed", by.FAILED || 0)}${stat("Suppressed addresses", stats.suppressed)}
      </dl>
      ${panelForm({
        id: "es",
        title: "Sender and allowed domains",
        fields,
        currency: "KES",
        submitText: "Save settings",
        open: !set.configured,
      })}
      <section class="panel" aria-labelledby="h-ob">
        <h2 id="h-ob">Outbox</h2>
        <form class="inline" method="get" action="#/admin/email">
          <label for="ob-st">Show</label
          ><select id="ob-st" name="status">
            <option value="">All</option>
            ${["QUEUED", "SENT", "FAILED", "CANCELLED"].map(
              (s) =>
                html`<option value="${s}" ${s === status ? html` selected` : ""}>
                  ${label(s)}
                </option>`,
            )}</select
          ><button class="btn" type="submit">Filter</button>
        </form>
        ${table({
          caption: "Email outbox",
          rows: box.items || [],
          emptyText: "The outbox is empty.",
          columns: [
            { label: "Created", rowHeader: true, render: (e) => dateTime(e.created_at) },
            { label: "To", key: "to_address" },
            { label: "Subject", key: "subject" },
            { label: "Status", render: (e) => statusBadge(e.status) },
            { label: "Problem", key: "last_error" },
            {
              label: "Action",
              render: (e) =>
                e.status === "QUEUED"
                  ? btn("Cancel", "cancel", { id: e.id })
                  : e.status === "FAILED"
                    ? btn("Try again", "requeue", { id: e.id })
                    : "",
            },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-su">
        <h2 id="h-su">Addresses the Lab will not email</h2>
        ${table({
          caption: "Suppressed addresses",
          rows: sup.items || [],
          emptyText: "No suppressed addresses.",
          columns: [
            { label: "Address", rowHeader: true, key: "address" },
            { label: "Reason", key: "reason" },
            { label: "Source", render: (s) => label(s.source) },
            {
              label: "Action",
              render: (s) => btn("Allow again", "unsuppress", { addr: s.address }),
            },
          ],
        })}
        ${panelForm({
          id: "su",
          title: "Stop emailing an address",
          fields: [
            { name: "address", label: "Address", type: "text", required: true },
            { name: "reason", label: "Reason", type: "text" },
          ],
          currency: "KES",
          submitText: "Add to the list",
        })}
      </section>`,
    (root) => {
      mountForm(root, "#es", fields, "KES", async (b) => {
        await api.put("/email/settings", {
          ...b,
          hourly_cap: b.hourly_cap ?? 200,
          enabled: b.enabled ?? true,
        });
        toast("Email settings saved.");
        ctx.refresh();
      });
      mountForm(
        root,
        "#su",
        [
          { name: "address", label: "Address", required: true },
          { name: "reason", label: "Reason" },
        ],
        "KES",
        async (b) => {
          await api.post("/email/suppressions", b);
          toast("Address added.");
          ctx.refresh();
        },
      );
      wireActions(
        root,
        {
          cancel: async (d) => {
            await api.post(`/email/outbox/${enc(d.id)}/cancel`, {});
            return "Cancelled.";
          },
          requeue: async (d) => {
            await api.post(`/email/outbox/${enc(d.id)}/requeue`, {});
            return "Queued again.";
          },
          unsuppress: async (d) => {
            if (
              !(await confirmAction(`Allow the Lab to email ${d.addr} again?`, {
                confirmText: "Allow",
                danger: false,
              }))
            )
              return false;
            await api.del(`/email/suppressions/${enc(d.addr)}`);
            return "Address allowed.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  );
}

// ---- portal integration (FE-INT-01) -----------------------------------------------------------------------------------
export async function integration(ctx) {
  const { api, me } = ctx;
  guard(me, "user.manage");
  const [dash, dead, outbox, creds] = (
    await Promise.allSettled([
      api.get("/integration/v1/dashboard"),
      api.get("/integration/v1/outbox/dead-letter"),
      api.get("/integration/v1/outbox"),
      api.get("/integration/v1/credentials"),
    ])
  ).map(settled);
  if (!dash)
    return shell(
      "Portal sync",
      html`${pageHeader("Portal sync", { actions: back })}${notice(
        "info",
        "The portal sync belongs to an institution. Sign in as an institution administrator to see it. Platform administrators see the overview under System administration.",
      )}`,
    );
  const credTools = credentialPanel(api);
  const ev = dash.eventCounts || {};
  const sum = (o) => Object.values(o || {}).reduce((a, b) => a + Number(b || 0), 0);
  return shell(
    "Portal sync",
    html`${pageHeader("Portal sync", {
        sub: "Events passing between the Lab and the college portal.",
        actions: back,
      })}
      <p>
        ${statusBadge(dash.health)}
        ${dash.lastFailure
          ? html`Last failure:
            ${typeof dash.lastFailure === "string"
              ? dash.lastFailure
              : JSON.stringify(dash.lastFailure)}`
          : ""}
      </p>
      <dl class="stats">
        ${stat("Received", sum(ev.IN))}${stat("Sent", sum(ev.OUT))}${stat(
          "Oldest waiting",
          ageText(dash.oldestPendingAgeSeconds),
          dash.oldestPendingEventType ? label(dash.oldestPendingEventType) : "",
        )}${stat("Active credentials", dash.activeCredentials)}
      </dl>
      <section class="panel" aria-labelledby="h-dl">
        <h2 id="h-dl">Dead letters</h2>
        <p class="hint">
          Events that ran out of retries. Fix the cause, then put them back in the queue.
        </p>
        ${table({
          caption: "Dead-letter events",
          rows: dead || [],
          emptyText: "No dead letters.",
          columns: [
            { label: "Created", rowHeader: true, render: (e) => dateTime(e.created_at) },
            { label: "Event", render: (e) => label(e.event_type) },
            { label: "Attempts", num: true, key: "attempts" },
            { label: "Last problem", key: "last_error" },
            { label: "Action", render: (e) => btn("Queue again", "requeue", { id: e.event_id }) },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-ox">
        <h2 id="h-ox">Waiting to be sent</h2>
        ${table({
          caption: "Outbound events waiting",
          rows: outbox || [],
          emptyText: "Nothing is waiting.",
          columns: [
            { label: "Created", rowHeader: true, render: (e) => dateTime(e.created_at) },
            { label: "Event", render: (e) => label(e.event_type) },
            { label: "Status", render: (e) => statusBadge(e.status) },
            { label: "Attempts", num: true, key: "attempts" },
            { label: "Last problem", key: "last_error" },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-cr">
        <h2 id="h-cr">Credentials</h2>
        <p class="hint">Secrets are never shown here.</p>
        ${table({
          caption: "Integration credentials",
          rows: creds || [],
          emptyText: "No credentials issued.",
          columns: [
            { label: "Key", rowHeader: true, key: "key_id" },
            { label: "Direction", render: (c) => label(c.direction) },
            { label: "Status", render: (c) => statusBadge(c.status) },
            { label: "Issued", render: (c) => dateTime(c.created_at) },
            { label: "Note", key: "notes" },
            { label: "Action", render: revokeButton },
          ],
        })}
      </section>
      ${credTools.node}`,
    (root) => {
      credTools.mount(root, ctx);
      wireActions(
        root,
        {
          requeue: async (d) => {
            await api.post(`/integration/v1/outbox/${enc(d.id)}/requeue`, {});
            return "Queued again.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  );
}

// ---- webhooks (FE-ADM-06, webhook half) -------------------------------------------------------------------------------
export async function webhooks(ctx) {
  const { api, me, query } = ctx;
  guard(me, "webhook.manage");
  const status = query?.status || "";
  const [health, subs, cat, dels] = await Promise.all([
    api.get("/webhooks/health"),
    api.get("/webhooks"),
    api.get("/webhooks/events"),
    api.get("/webhooks/deliveries", { status, limit: 50 }),
  ]);
  const f = [
    { name: "url", label: "Receiver address (https)", type: "text", required: true },
    {
      name: "events",
      label: "Events",
      type: "list",
      required: true,
      hint: `One per line. Available: ${(cat || []).map((c) => c.type).join(", ") || "none seen yet"}. Use * for all.`,
    },
    { name: "description", label: "What it is for", type: "text" },
  ];
  return shell(
    "Webhooks",
    html`${pageHeader("Webhooks", {
        sub: "Signed notices the Lab sends to your own systems when something happens.",
        actions: back,
      })}
      <div id="secret" aria-live="polite"></div>
      <dl class="stats">
        ${stat("Subscriptions", health.subscriptions)}${stat("Waiting", health.pending)}${stat(
          "Delivered",
          health.delivered,
        )}${stat("Dead", health.dead)}
      </dl>
      ${(health.disabled || []).length
        ? notice(
            "error",
            `${health.disabled.length} subscription(s) were switched off after ten dead deliveries in a row. Fix the receiver, then resume them.`,
          )
        : ""}
      <section class="panel" aria-labelledby="h-sb">
        <h2 id="h-sb">Subscriptions</h2>
        ${table({
          caption: "Webhook subscriptions",
          rows: subs.items || [],
          emptyText: "No subscriptions yet.",
          columns: [
            { label: "Receiver", rowHeader: true, key: "url" },
            { label: "Events", render: (s) => (s.events || []).join(", ") },
            { label: "Status", render: (s) => statusBadge(s.status) },
            { label: "Dead in a row", num: true, key: "consecutive_dead" },
            {
              label: "Actions",
              render: (s) =>
                html`${s.status === "ACTIVE"
                  ? btn("Pause", "pause", { id: s.id })
                  : btn("Resume", "resume", { id: s.id })}
                ${btn("Send a test", "test", { id: s.id })}
                ${btn("New secret", "rotate", { id: s.id })}
                ${btn("Delete", "delete", { id: s.id })}`,
            },
          ],
        })}
        ${panelForm({
          id: "wh",
          title: "Add a subscription",
          fields: f,
          currency: "KES",
          submitText: "Create subscription",
          hint: "The signing secret is shown once, straight after you create it.",
        })}
      </section>
      <section class="panel" aria-labelledby="h-dv">
        <h2 id="h-dv">Recent deliveries</h2>
        <form class="inline" method="get" action="#/admin/webhooks">
          <label for="dv-st">Show</label
          ><select id="dv-st" name="status">
            <option value="">All</option>
            ${["PENDING", "DELIVERED", "DEAD"].map(
              (s) =>
                html`<option value="${s}" ${s === status ? html` selected` : ""}>
                  ${label(s)}
                </option>`,
            )}</select
          ><button class="btn" type="submit">Filter</button>
        </form>
        ${table({
          caption: "Webhook deliveries",
          rows: dels || [],
          emptyText: "No deliveries yet.",
          columns: [
            { label: "Created", rowHeader: true, render: (d) => dateTime(d.created_at) },
            { label: "Event", key: "event_type" },
            { label: "Status", render: (d) => statusBadge(d.status) },
            { label: "Attempts", num: true, key: "attempts" },
            { label: "Problem", key: "last_error" },
            {
              label: "Action",
              render: (d) =>
                d.status !== "PENDING" ? btn("Send again", "redeliver", { id: d.id }) : "",
            },
          ],
        })}
      </section>`,
    (root) => {
      const show = (secret) => {
        const o = root.querySelector("#secret");
        if (o)
          o.innerHTML = notice(
            "success",
            `Signing secret (copy it now, it is not shown again): ${secret}`,
          ).toString();
      };
      mountForm(root, "#wh", f, "KES", async (b) => {
        const r = await api.post("/webhooks", b);
        toast("Subscription created.");
        show(r.secret);
        root.querySelector("#wh")?.reset();
      });
      wireActions(
        root,
        {
          test: async (d) => {
            await api.post(`/webhooks/${enc(d.id)}/test`, {});
            return "A test event was queued. It is delivered with the next delivery run.";
          },
          pause: async (d) => {
            await api.request("PATCH", `/webhooks/${enc(d.id)}`, { body: { status: "PAUSED" } });
            return "Paused.";
          },
          resume: async (d) => {
            await api.request("PATCH", `/webhooks/${enc(d.id)}`, { body: { status: "ACTIVE" } });
            return "Resumed.";
          },
          rotate: async (d) => {
            if (
              !(await confirmAction(
                "The old secret stops working at once. The receiver must be given the new one.",
                { confirmText: "Make a new secret" },
              ))
            )
              return false;
            show((await api.post(`/webhooks/${enc(d.id)}/rotate-secret`, {})).secret);
            return false;
          },
          delete: async (d) => {
            if (
              !(await confirmAction(
                "Delete this subscription? Deliveries still waiting are cancelled.",
                { confirmText: "Delete" },
              ))
            )
              return false;
            await api.del(`/webhooks/${enc(d.id)}`);
            return "Deleted.";
          },
          redeliver: async (d) => {
            await api.post(`/webhooks/deliveries/${enc(d.id)}/redeliver`, {});
            return "Queued again.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  );
}

// ---- AI review queue, usage and budget (FE-AI-04) ---------------------------------------------------------------------
export async function aiAdmin(ctx) {
  const { api, me } = ctx;
  guard(me, "assessment.read_all");
  const admin = can(me, "user.manage");
  const props = asArr(await api.get("/ai/proposals", { status: "PROPOSED" }).catch(() => []));
  const [rev, use, aiOn] = await Promise.all([
    api.get("/ai/reviews", { status: "PENDING" }),
    admin ? api.get("/ai/usage").catch(() => null) : Promise.resolve(null),
    admin ? api.get("/ai/enabled").catch(() => null) : Promise.resolve(null),
  ]);
  const b = use && use.budget;
  return shell(
    "AI review and budget",
    html`${pageHeader("AI review and budget", {
        sub: "Answers the Lab held back for a person to read. Nothing a held answer says reaches a student until you release it.",
        actions: back,
      })}
      <section class="panel" aria-labelledby="h-rv">
        <h2 id="h-rv">Held answers (${rev.total ?? (rev.items || []).length})</h2>
        ${table({
          caption: "Held AI answers",
          rows: rev.items || [],
          emptyText: "No answers are waiting for review.",
          columns: [
            { label: "Held", rowHeader: true, render: (r) => dateTime(r.created_at) },
            { label: "Why", key: "reason" },
            { label: "Answer", key: "content" },
            {
              label: "Decision",
              render: (r) =>
                html`${btn("Release", "release", { id: r.id })}
                ${btn("Reject", "reject", { id: r.id })}`,
            },
          ],
        })}
      </section>
      ${proposalsPanel(props)} ${admin && aiOn ? killSwitchPanel(aiOn, b) : ""}
      ${use
        ? html`<section class="panel" aria-labelledby="h-us">
            <h2 id="h-us">Use in ${use.month}</h2>
            <dl class="stats">
              ${stat("Conversations", use.conversations)}${stat("AI answers", use.ai_turns)}${stat(
                "People using it",
                use.active_users,
              )}${stat("Held", use.held)}${stat("Fallbacks", use.fallbacks)}${stat(
                "Cost",
                microText(use.cost_micro),
              )}
            </dl>
            <p>
              Budget: ${statusBadge((b || {}).state || "NO_CAP")} spent
              ${microText((b || {}).spent_micro)} of ${microText((b || {}).cap_micro)}.
            </p>
            ${table({
              caption: "Use by assistant",
              rows: use.by_actor || [],
              emptyText: "No AI use this month.",
              columns: [
                {
                  label: "Assistant",
                  rowHeader: true,
                  render: (a) => label(a.actor || a.actor_key || ""),
                },
                { label: "Answers", num: true, render: (a) => a.turns ?? a.ai_turns ?? "" },
              ],
            })}
            ${panelForm({
              id: "bg",
              title: "Set the monthly limit",
              fields: [
                {
                  name: "limit",
                  label: "Monthly limit (in currency units)",
                  type: "text",
                  required: true,
                  hint: "When it is reached the assistants fall back to their rule-based answers.",
                },
                {
                  name: "alert_pct",
                  label: "Warn at (percent)",
                  type: "number",
                  value: 80,
                  min: 1,
                },
              ],
              currency: "KES",
              submitText: "Save limit",
            })}
          </section>`
        : ""}`,
    (root) => {
      mountProposals(root, api, ctx);
      if (admin && aiOn) wireKillSwitch(root, api, ctx); // FE-AI-04: the assistants' own on/off switch (batch 46; replaces the monthly-limit-of-zero stand-in)
      wireActions(
        root,
        {
          release: async (d) => {
            if (
              !(await confirmAction("Release this answer to the student?", {
                confirmText: "Release",
                danger: false,
              }))
            )
              return false;
            await api.post(`/ai/reviews/${enc(d.id)}/decision`, { approve: true });
            return "Released.";
          },
          reject: async (d) => {
            await api.post(`/ai/reviews/${enc(d.id)}/decision`, { approve: false });
            return "Rejected.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
      if (use)
        mountForm(
          root,
          "#bg",
          [
            { name: "limit", label: "Monthly limit", required: true },
            { name: "alert_pct", label: "Warn at", type: "number" },
          ],
          "KES",
          async (v) => {
            await api.put("/ai/budget", {
              monthly_cap_micro: toMicro(v.limit),
              alert_pct: v.alert_pct ?? 80,
            });
            toast("Limit saved.");
            ctx.refresh();
          },
        );
    },
  );
}

// ---- LMS gradebook links (FE-INT-02) ----------------------------------------------------------------------------------
export async function lms(ctx) {
  const { api, me } = ctx;
  guard(me, "programme.manage");
  const links = await api.get("/lms/links", { limit: 200 });
  const linker = await lmsLinkPanel(api);
  const layouts = [
    { value: "generic", label: "Generic" },
    { value: "moodle", label: "Moodle" },
    { value: "canvas", label: "Canvas" },
  ];
  return shell(
    "LMS gradebooks",
    html`${pageHeader("LMS gradebooks", {
        sub: "Units linked to a course in your learning system. Download a file to import there. The Lab never talks to the LMS itself.",
        actions: back,
      })}
      <div class="field">
        <label for="lms-layout">File layout</label
        ><select id="lms-layout">
          ${layouts.map((l) => html`<option value="${l.value}">${l.label}</option>`)}
        </select>
      </div>
      ${table({
        caption: "Linked units",
        rows: links.items || [],
        emptyText: "No unit is linked to an LMS course yet.",
        columns: [
          { label: "Unit", rowHeader: true, key: "unit_code" },
          { label: "LMS course", key: "lms_course_id" },
          { label: "Course name", key: "lms_name" },
          {
            label: "Download",
            render: (l) => btn("Gradebook CSV", "dl", { unit: l.unit_id, code: l.unit_code }),
          },
          { label: "Link", render: unlinkButton },
        ],
      })}
      ${linker.node}`,
    (root) => {
      linker.mount(root, ctx);
      wireActions(root, {
        dl: async (d) => {
          const layout = root.querySelector("#lms-layout")?.value || "generic";
          saveBlob(
            await api.blob(`/export/lms/${enc(d.unit)}/gradebook.csv`, { layout }),
            `gradebook-${d.code}-${layout}.csv`,
          );
          return "Download started.";
        },
      });
    },
  );
}

// ---- scenario library (FE-SCN-05) -------------------------------------------------------------------------------------
export async function library(ctx) {
  const { api, me, query } = ctx;
  const domain = query?.domain || "",
    difficulty = query?.difficulty || "";
  const cat = await api.get("/scenarios/library/catalogue", { domain, difficulty, limit: 100 });
  const items = cat.items || [],
    canImport = can(me, "scenario.manage", "programme.manage");
  const domains = [...new Set(items.map((i) => i.domain))].sort();
  return {
    title: "Scenario library",
    nav: "scenarios",
    body: html`${pageHeader("Scenario library", {
        sub: "Ready-made scenarios. Importing makes a draft your institution owns; a second person publishes it.",
      })}
      <form class="inline" method="get" action="#/scenarios/library">
        <label for="lb-d">Area</label
        ><select id="lb-d" name="domain">
          <option value="">All</option>
          ${domains.map(
            (d) =>
              html`<option value="${d}" ${d === domain ? html` selected` : ""}>
                ${label(d)}
              </option>`,
          )}
        </select>
        <label for="lb-f">Level</label
        ><select id="lb-f" name="difficulty">
          <option value="">All</option>
          ${["EASY", "MEDIUM", "HARD"].map(
            (d) =>
              html`<option value="${d}" ${d === difficulty ? html` selected` : ""}>
                ${label(d)}
              </option>`,
          )}</select
        ><button class="btn" type="submit">Filter</button>
      </form>
      ${table({
        caption: "Library scenarios",
        rows: items,
        emptyText: "The library is empty.",
        columns: [
          { label: "Title", rowHeader: true, key: "title" },
          { label: "Area", render: (i) => label(i.domain) },
          { label: "Level", render: (i) => label(i.difficulty) },
          { label: "Stages", num: true, key: "stages" },
          { label: "About", key: "description" },
          {
            label: "Import",
            render: (i) =>
              canImport
                ? btn("Import as draft", "imp", { key: i.key, v: i.version_no, title: i.title })
                : "",
          },
        ],
      })}`,
    mount(root) {
      wireActions(root, {
        imp: async (d) => {
          if (
            !(await confirmAction(`Import "${d.title}" as a draft for your institution?`, {
              confirmText: "Import",
              danger: false,
            }))
          )
            return false;
          const r = await api.post(
            `/scenarios/library/${enc(d.key)}/import?version=${enc(d.v)}`,
            {},
          );
          const missing = (r && r.unmatched) || [];
          return missing.length
            ? `Imported. ${missing.length} competency code(s) did not match.`
            : "Imported as a draft.";
        },
      });
    },
  };
}

// ---- student roster from the college's student information system (FE-ADM-04) -----------------------------------------
const MAX_ROSTER = 600 * 1024; // the API body limit is about 1 MB by default
export function rosterPreview(r) {
  const bad = r.error_count || 0;
  return html`<section class="panel" aria-labelledby="h-rp">
    <h2 id="h-rp" tabindex="-1">Check result</h2>
    <dl class="stats">
      ${stat("Would be added", r.would_add)}${stat("Would change", r.would_change)}${stat(
        "Unchanged",
        r.unchanged,
      )}${stat("Rows with problems", bad)}${stat("Missing from this file", r.absent_from_file)}
    </dl>
    ${bad
      ? table({
          caption: "Rows with problems",
          rows: r.errors || [],
          columns: [
            {
              label: "Line",
              num: true,
              render: (e) => (e.line === null || e.line === undefined ? "" : e.line),
            },
            {
              label: "What to fix",
              rowHeader: true,
              render: (e) => (e.problems || [e.problem || e.error || ""]).join(" "),
            },
          ],
        })
      : notice("success", "Every row passed. Nothing has been applied yet.")}
    <div class="actions">
      ${!bad && (r.would_add || r.would_change)
        ? btn("Apply this roster", "apply", { sync: r.sync_id })
        : ""}
    </div>
  </section>`;
}
export async function roster(ctx) {
  const { api, me, query } = ctx;
  guard(me, "user.manage");
  const unlinked = query?.linked === "false";
  const [recs, rec] = await Promise.all([
    api.get("/sis/records", { linked: unlinked ? "false" : "", limit: 100 }),
    api.get("/sis/reconcile"),
  ]);
  const students = (await api.get("/users", { limit: 200 })).items.filter(
    (u) => u.role === "student",
  );
  return shell(
    "Student roster",
    html`${pageHeader("Student roster", {
        sub: "Check a roster file from the student information system first. Nothing changes until you apply it. Students are matched to Lab accounts by e-mail; accounts are never created here.",
        actions: back,
      })}
      <form id="ro" class="stack" novalidate>
        <div class="field">
          <label for="ro-file">Roster CSV file (optional)</label
          ><input id="ro-file" name="file" type="file" accept=".csv,text/csv" />
          <p class="hint">
            Or paste the rows below. Columns: admission_no, name, email, status (and optionally
            programme_code, cohort).
          </p>
        </div>
        <div class="field">
          <label for="ro-csv">CSV text</label><textarea id="ro-csv" name="csv" rows="6"></textarea>
        </div>
        <div class="actions">
          <button class="btn btn-primary" type="submit">Check the roster</button>
        </div>
      </form>
      <div id="ro-result" aria-live="polite"></div>
      <section class="panel" aria-labelledby="h-rc">
        <h2 id="h-rc">Where the roster and the Lab disagree</h2>
        ${rec.clean
          ? notice("success", "The roster and the Lab agree.")
          : html` ${table({
              caption: "On the roster but without a Lab account",
              rows: rec.sis_active_without_lab_account || [],
              emptyText: "Everyone active on the roster has an account.",
              columns: [
                { label: "Admission no.", rowHeader: true, key: "admission_no" },
                { label: "Name", key: "name" },
                { label: "E-mail", key: "email" },
              ],
            })}
            ${table({
              caption: "Lab students missing from the roster",
              rows: rec.lab_students_missing_from_sis || [],
              emptyText: "Every Lab student is on the roster.",
              columns: [
                { label: "Name", rowHeader: true, key: "name" },
                { label: "E-mail", key: "email" },
              ],
            })}
            ${table({
              caption: "Left the college but account still active",
              rows: rec.left_but_account_active || [],
              emptyText: "No leavers with an active account.",
              columns: [
                { label: "Name", rowHeader: true, key: "name" },
                { label: "E-mail", key: "email" },
              ],
            })}`}
      </section>
      <section class="panel" aria-labelledby="h-rr">
        <h2 id="h-rr">Roster entries (${recs.total ?? (recs.items || []).length})</h2>
        <p>
          <a class="btn btn-quiet" href="#/admin/roster${unlinked ? "" : "?linked=false"}"
            >${unlinked ? "Show everyone" : "Show only entries without a Lab account"}</a
          >
          ${btn("Download results for the SIS", "results")}
        </p>
        ${table({
          caption: "Roster entries",
          rows: recs.items || [],
          emptyText: "No roster entries yet.",
          columns: [
            { label: "Admission no.", rowHeader: true, key: "admission_no" },
            { label: "Name", key: "name" },
            { label: "E-mail", key: "email" },
            { label: "Cohort", key: "cohort" },
            { label: "Status", render: (r) => statusBadge(r.status) },
            {
              label: "Lab account",
              render: (r) =>
                r.user_id
                  ? "Linked"
                  : html`<label class="sr-only" for="ln-${r.admission_no}"
                        >Student for ${r.admission_no}</label
                      ><select id="ln-${r.admission_no}" data-adm="${r.admission_no}">
                        <option value="">Choose a student</option>
                        ${students.map(
                          (s) => html`<option value="${s.id}">${s.name} (${s.email})</option>`,
                        )}
                      </select>
                      ${btn("Link", "link", { adm: r.admission_no })}`,
            },
          ],
        })}
      </section>`,
    (root) => {
      const out = root.querySelector("#ro-result");
      onSubmit(root, "#ro", async (d, form) => {
        let text = (d.csv || "").trim();
        const f = form.querySelector("#ro-file")?.files?.[0];
        if (f) {
          if (f.size > MAX_ROSTER)
            throw new Error("That file is too large. Split it into files under about 600 KB.");
          text = await f.text();
        }
        if (!text.trim()) throw new Error("Choose a file or paste the CSV rows first.");
        out.innerHTML = rosterPreview(await api.post("/sis/validate", { csv: text })).toString();
        out.querySelector("#h-rp")?.focus?.();
      });
      const act = {
        apply: async (d) => {
          if (
            !(await confirmAction(
              "Apply this roster? Students are matched to Lab accounts by e-mail.",
              { confirmText: "Apply", danger: false },
            ))
          )
            return false;
          const r = await api.post(`/sis/syncs/${enc(d.sync)}/apply`, {});
          toast(
            `Roster applied: ${r.added} added, ${r.changed} changed, ${r.newly_linked} newly linked.`,
          );
          ctx.refresh();
          return false;
        },
        link: async (d, b) => {
          const v = root.querySelector(`select[data-adm="${CSS.escape(d.adm)}"]`)?.value;
          if (!v) {
            b.disabled = false;
            throw new Error("Choose a student to link first.");
          }
          await api.post(`/sis/records/${enc(d.adm)}/link`, { user_id: v });
          return "Linked.";
        },
        results: async () => {
          saveBlob(await api.blob("/sis/results.csv"), "results.csv");
          return "Download started.";
        },
      };
      wireActions(root, act, { onDone: () => ctx.refresh() });
    },
  );
}
