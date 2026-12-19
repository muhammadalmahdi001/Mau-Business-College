// Batch 46: the screens the batch 45 routes were waiting for. Every rule stays on the server; these screens ask, show the answer and show the refusal.
//   /admin/api-keys           FE-ADM-06   create (scopes), rotate, revoke; the secret is shown once and never re-drawn into a saved page
//   /c/:cid/periods           FE-ACC-04   open / closed / locked stage, lock, unlock with a reason, lock everything through a date, lock history
//   /c/:cid/inventory-moves   FE-INV-05   warehouse transfers (request, send, receive), damaged-stock write-off, obsolete stock report
//   /attachments              FE-ATT-01   placements, propose one, give a registered supervisor a sign-in
//   /attachments/:pid         FE-ATT-01   one placement: hours, logbook, tasks, incidents, assessment, feedback, and the moves each person may make
//   /employer                 FE-ATT-02   the supervisor's inbox
//   panels used by other pages: devicesPanel (FE-AUTH-11), shelf notes (FE-LRN-02), renamePanel (FE-ACC-02), roleChangePanel and userDevices (FE-ADM-01),
//   orgEditPanel (FE-CO-04), flag button (FE-AI-02), killSwitchPanel (FE-AI-04), signoffPanel (FE-ACC-13)
import { html, raw, esc } from "./html.js";
import {
  loadPlacementExtras,
  placementExtrasPanels,
  mountPlacementExtras,
  suggestionsPanel,
  mountSuggestions,
} from "./view-batch51c.js";
import {
  pageHeader,
  table,
  notice,
  stat,
  statusBadge,
  badge,
  empty,
  can,
  field,
} from "./components.js";
import { toast, confirmAction, askText, onSubmit } from "./dom.js";
import { label, date, dateTime, today, isIsoDate, money } from "./format.js";
import { panelForm, mountForm, wireActions } from "./forms.js";
import { companyHref } from "./layout.js";
import { isStopped } from "./helpers44.js";
import * as h from "./helpers46.js";

const enc = encodeURIComponent;
const PC = (c) => `/companies/${enc(c.id)}`;
const asItems = (r) => (Array.isArray(r) ? r : r?.items || []);
const guard = (me, ...perms) => {
  if (!can(me, ...perms))
    throw Object.assign(new Error("forbidden"), {
      status: 403,
      detail: "Your role cannot open this page.",
    });
};
const btn = (text, act, data = {}, cls = "btn") =>
  html`<button
    class="${cls}"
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
const box = (id) => html`<div id="${id}" class="result" aria-live="polite" tabindex="-1"></div>`;
const put = (root, id, node) => {
  const el = root.querySelector("#" + id);
  if (el) {
    el.innerHTML = html`${node}`.toString();
    el.focus?.();
  }
};
const short = (id) => (id ? String(id).slice(0, 8) : "");
const SR = (t) => html`<span class="sr-only"> ${t}</span>`;

// ============================================================================================ FE-AUTH-11: devices
export function devicesPanel(devices, { userId = "", mine = true } = {}) {
  const rows = h.deviceRows(devices);
  const act = (d) => {
    if (!d.address)
      return html`<span class="muted">Cannot be changed here: the name contains a slash.</span>`;
    const extra = userId ? { uid: userId } : {};
    return html`${mine && d.live && !d.trusted
      ? btn(html`Trust${SR(d.device)}`, "dev-trust", { device: d.device }, "btn btn-quiet")
      : ""}
    ${d.live || d.trusted
      ? btn(
          html`Sign out${SR(d.device)}`,
          "dev-revoke",
          { device: d.device, ...extra },
          "btn btn-quiet",
        )
      : html`<span class="muted">Nothing open</span>`}`;
  };
  return html`<section class="panel" aria-labelledby="h-dev">
    <h2 id="h-dev">${mine ? "Where you are signed in" : "Where they are signed in"}</h2>
    ${table({
      caption: "Devices",
      rows,
      emptyText: "No devices recorded.",
      columns: [
        { label: "Device", rowHeader: true, key: "device" },
        { label: "Open sessions", num: true, key: "active" },
        {
          label: "Trusted",
          render: (d) => (d.trusted ? badge("trusted", "good") : badge("not trusted", "muted")),
        },
        { label: "First seen", render: (d) => dateTime(d.first_seen) },
        { label: "Last seen", render: (d) => dateTime(d.last_seen) },
        { label: "Change", render: act },
      ],
    })}
    <p class="hint">
      ${mine ? "Trusting a device skips the extra sign-in checks on it. " : ""}Signing a device out
      ends every session on it and withdraws its trust.
      ${mine ? "If it is the device you are using now, you will be asked to sign in again." : ""}
    </p>
  </section>`;
}
export function wireDevices(root, api, ctx) {
  wireActions(
    root,
    {
      "dev-trust": async (d) => {
        await api.post(`/security/devices/${enc(d.device)}/trust`, {});
        return `${d.device} is trusted.`;
      },
      "dev-revoke": async (d) => {
        if (
          !(await confirmAction(
            `Sign "${d.device}" out everywhere? Every open session on it ends and its trust is withdrawn.`,
            { confirmText: "Sign it out" },
          ))
        )
          return false;
        const r = await api.del(
          `/security/devices/${enc(d.device)}${d.uid ? `?user_id=${enc(d.uid)}` : ""}`,
        );
        return `${r?.sessions_revoked ?? 0} session(s) ended.`;
      },
    },
    { onDone: () => ctx.refresh() },
  );
}

// ============================================================================================ FE-ADM-06: API keys
let lastKeys = [];
const keysTable = (keys) =>
  table({
    caption: "API keys",
    rows: keys,
    emptyText: "No API keys yet.",
    columns: [
      { label: "Name", rowHeader: true, key: "name" },
      { label: "Starts with", render: (k) => html`<code>${k.prefix || ""}</code>` },
      {
        label: "Scopes",
        render: (k) =>
          html`<ul class="chips">
            ${(k.scopes || []).map((s) => html`<li>${s}</li>`)}
          </ul>`,
      },
      { label: "Created", render: (k) => date(k.created_at) },
      { label: "Last used", render: (k) => (k.last_used_at ? dateTime(k.last_used_at) : "never") },
      {
        label: "State",
        render: (k) => {
          const s = h.keyState(k);
          return badge(s.text, s.tone);
        },
      },
      {
        label: "Change",
        render: (k) =>
          k.revoked_at
            ? ""
            : html`${btn(
                html`Rotate${SR(k.name)}`,
                "key-rotate",
                { id: k.id, name: k.name },
                "btn btn-quiet",
              )}
              ${btn(
                html`Revoke${SR(k.name)}`,
                "key-revoke",
                { id: k.id, name: k.name },
                "btn btn-quiet",
              )}`,
      },
    ],
  });

export async function apiKeys(ctx) {
  const { api, me } = ctx;
  guard(me, "user.manage");
  lastKeys = asItems(await api.get("/api-keys"));
  const scopeFields = h.SCOPE_DOMAINS.map((d) =>
    field({
      id: `sc-${d}`,
      name: `scope-${d}`,
      label: label(d),
      options: [
        { value: "", label: "No access" },
        { value: "read", label: "Read" },
        { value: "write", label: "Write" },
      ],
    }),
  );
  return {
    title: "API keys",
    nav: "system",
    body: html`${pageHeader("API keys", {
        sub: "Keys let another system call the Lab's API. A key can only do what its scopes allow, and its secret is shown once.",
        actions: html`<a class="btn btn-quiet" href="#/admin/system">System administration</a>
          <a class="btn btn-quiet" href="#/admin/webhooks">Webhooks</a>`,
      })}
      <div id="key-secret" aria-live="polite" tabindex="-1"></div>
      <section class="panel" aria-labelledby="h-keys">
        <h2 id="h-keys">Keys</h2>
        <div id="keys-table">${keysTable(lastKeys)}</div>
        <p class="hint">
          Rotating a key makes a new one with the same name, scopes and remaining life, and revokes
          the old one in the same step. Whatever uses the old key stops working at once.
        </p>
      </section>
      <section class="panel" aria-labelledby="h-newkey">
        <h2 id="h-newkey">Create a key</h2>
        <form id="f-key" class="stack" novalidate>
          ${field({
            id: "k-name",
            name: "name",
            label: "Name",
            required: true,
            hint: "What it is used for, for example Finance dashboard.",
          })}
          <fieldset>
            <legend>Scopes</legend>
            <p class="hint">Give the least access that works. Read-only is usually enough.</p>
            <div class="grid">${scopeFields}</div>
          </fieldset>
          ${field({
            id: "k-extra",
            name: "scopes_text",
            label: "More scopes (optional)",
            hint: "Separated by commas, for example sales:read, hr:read.",
          })}
          ${field({
            id: "k-days",
            name: "expires_in_days",
            label: "Expires after (days, optional)",
            type: "number",
            attrs: ' inputmode="numeric" min="1" max="3650"',
            hint: "Leave empty for a key that does not expire.",
          })}
          <div class="actions">
            <button class="btn btn-primary" type="submit">Create key</button>
          </div>
        </form>
      </section>`,
    mount(root) {
      // The secret goes into the page by script after it has loaded, and the page is never re-drawn with it (a re-draw would be saved as an offline copy).
      const showSecret = (title, r) => {
        put(
          root,
          "key-secret",
          html`<section class="panel" aria-labelledby="h-sec">
            <h2 id="h-sec">${title}</h2>
            ${notice(
              "info",
              html`Copy this key now. It is not shown again:
                <code id="sec-text">${r.secret}</code>`,
            )}
            <div class="actions">
              ${btn("Copy the key", "key-copy", {}, "btn btn-primary")}
              ${btn("Hide it", "key-hide", {}, "btn btn-quiet")}
            </div>
          </section>`,
        );
      };
      const redraw = async () => {
        lastKeys = asItems(await api.get("/api-keys"));
        const el = root.querySelector("#keys-table");
        if (el) el.innerHTML = keysTable(lastKeys).toString();
      };
      onSubmit(root, "#f-key", async (d, form) => {
        const body = { name: String(d.name || "").trim(), scopes: h.scopesFromForm(d) };
        if (!body.name) throw new Error("Name: enter a value.");
        const days = h.expiryDays(d.expires_in_days);
        if (days) body.expires_in_days = days;
        const r = await api.post("/api-keys", body);
        form.reset();
        toast("Key created.");
        showSecret("Your new key", r);
        await redraw();
      });
      wireActions(root, {
        "key-rotate": async (d) => {
          if (
            !(await confirmAction(
              `Replace "${d.name}"? The old key stops working at once; anything using it must be given the new one.`,
              { confirmText: "Rotate the key", danger: false },
            ))
          )
            return false;
          const r = await api.post(`/api-keys/${enc(d.id)}/rotate`, {});
          showSecret(`New key for ${d.name}`, r);
          await redraw();
          return "Key rotated.";
        },
        "key-revoke": async (d) => {
          if (
            !(await confirmAction(`Revoke "${d.name}"? Anything using it stops working.`, {
              confirmText: "Revoke",
            }))
          )
            return false;
          await api.del(`/api-keys/${enc(d.id)}`);
          await redraw();
          return "Key revoked.";
        },
        "key-copy": async () => {
          const t = root.querySelector("#sec-text")?.textContent || "";
          try {
            await navigator.clipboard.writeText(t);
            return "Copied.";
          } catch {
            return "Copying was blocked. Select the key and copy it by hand.";
          }
        },
        "key-hide": () => {
          put(root, "key-secret", "");
          return false;
        },
      });
    },
  };
}

// ============================================================================================ FE-LRN-02: shelf notes
export function shelfNoteLine(item) {
  return html`<p class="shelf-note">
    ${item.note
      ? html`<strong>Your note:</strong> ${item.note}`
      : html`<span class="muted">No note.</span>`}
    ${btn(
      html`${item.note ? "Edit note" : "Add a note"}${SR(item.title || "")}`,
      "shelf-note",
      { id: item.id, note: item.note || "" },
      "btn btn-quiet",
    )}
  </p>`;
}
export function wireShelfNotes(root, api, ctx) {
  wireActions(
    root,
    {
      "shelf-note": async (d) => {
        const t = await askText("Note on this saved item", {
          label: "Note (optional, up to 300 characters)",
          value: d.note || "",
          multiline: true,
          confirmText: "Save note",
          check: h.noteProblem,
        });
        if (t === null) return false;
        await api.patch(`/me/shelf/${enc(d.id)}`, { note: t });
        return t ? "Note saved." : "Note removed.";
      },
    },
    { onDone: () => ctx.refresh() },
  );
}

// ============================================================================================ FE-ACC-02: rename an account
export function renamePanel(accounts) {
  const list = h.renameable(accounts);
  if (!list.length) return "";
  return html`<section class="panel" aria-labelledby="h-ren">
    <h2 id="h-ren">Rename an account</h2>
    <form id="f-rename" class="stack" novalidate>
      ${field({
        id: "rn-acc",
        name: "account",
        label: "Account",
        required: true,
        options: [
          { value: "", label: "Choose an account" },
          ...list.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` })),
        ],
      })}
      ${field({
        id: "rn-name",
        name: "name",
        label: "New name",
        required: true,
        hint: "Only the name changes. The code and everything already posted stay as they are, and the change is written to the audit trail with the old and new name. Control accounts cannot be renamed.",
      })}
      <div class="actions"><button class="btn" type="submit">Rename</button></div>
    </form>
  </section>`;
}
export function wireRename(root, api, ctx, accounts) {
  const P = PC(ctx.company);
  onSubmit(root, "#f-rename", async (d) => {
    const acc = (accounts || []).find((a) => a.id === d.account);
    if (!acc) throw new Error("Choose an account.");
    const p = h.renameProblem(acc, d.name, accounts);
    if (p) throw new Error(p);
    await api.put(`${P}/accounts/${enc(acc.id)}`, { name: d.name.trim() });
    toast(`${acc.code} is now called ${d.name.trim()}.`);
    ctx.refresh();
  });
}

// ============================================================================================ FE-ADM-01: change a user's role
export function roleChangePanel(users, me) {
  const roles = h.roleChoices(me);
  return html`<section class="panel" aria-labelledby="h-role">
    <h2 id="h-role">Change someone's role</h2>
    <form id="f-role" class="stack" novalidate>
      ${field({
        id: "rc-user",
        name: "user",
        label: "Person",
        required: true,
        options: [
          { value: "", label: "Choose a person" },
          ...users
            .filter((u) => u.id !== me.user_id)
            .map((u) => ({ value: u.id, label: `${u.name} (${label(u.role)})` })),
        ],
      })}
      ${field({
        id: "rc-role",
        name: "role",
        label: "New role",
        required: true,
        options: [
          { value: "", label: "Choose a role" },
          ...roles.map((r) => ({ value: r, label: label(r) })),
        ],
      })}
      ${field({
        id: "rc-why",
        name: "reason",
        label: "Reason",
        required: true,
        hint: "Goes on the audit trail. The person is signed out everywhere and signs in again with the new role. You cannot change your own role, and the last administrator cannot be demoted.",
      })}
      <div class="actions"><button class="btn btn-danger" type="submit">Change role</button></div>
    </form>
  </section>`;
}
export function wireRoleChange(root, api, ctx, users) {
  onSubmit(root, "#f-role", async (d) => {
    const user = users.find((u) => u.id === d.user),
      p = h.roleChangeProblem({ me: ctx.me, user, role: d.role, reason: d.reason });
    if (p) throw new Error(p);
    if (
      !(await confirmAction(
        `Change ${user.name} from ${label(user.role)} to ${label(d.role)}? They will be signed out everywhere.`,
        { confirmText: "Change role" },
      ))
    )
      return;
    const r = await api.put(`/users/${enc(user.id)}/role`, {
      role: d.role,
      reason: d.reason.trim(),
    });
    toast(
      `${user.name} is now ${label(r.role || d.role)}. ${r.sessions_revoked ?? 0} session(s) ended.`,
    );
    ctx.refresh();
  });
}
export const userDevicesLink = (u) =>
  html`<a class="btn btn-quiet" href="#/admin/users?devices=${enc(u.id)}"
    >Devices${SR(`of ${u.name}`)}</a
  >`;

// ============================================================================================ FE-CO-04: edit and delete departments and positions
export function orgEditPanel(structure) {
  if (!structure.length) return "";
  const depts = structure.map((d) => ({ value: d.id, label: d.name })),
    poss = structure.flatMap((d) =>
      (d.positions || []).map((p) => ({ value: p.id, label: `${p.title} (${d.name})` })),
    );
  return html`<section class="panel" aria-labelledby="h-orgedit">
      <h2 id="h-orgedit">Change or remove a department</h2>
      <form id="f-dept-edit" class="stack" novalidate>
        ${field({
          id: "de-id",
          name: "id",
          label: "Department",
          required: true,
          options: [{ value: "", label: "Choose a department" }, ...depts],
        })}
        ${field({ id: "de-name", name: "name", label: "New name (leave empty to keep it)" })}
        ${field({
          id: "de-parent",
          value: "__keep",
          name: "parent_id",
          label: "Part of",
          options: [
            { value: "__keep", label: "(keep as it is)" },
            { value: "", label: "(none: a top-level department)" },
            ...depts,
          ],
        })}
        <div class="actions">
          <button class="btn" type="submit">Save changes</button> ${btn(
            "Delete this department",
            "dept-delete",
            {},
            "btn btn-danger",
          )}
        </div>
      </form>
      <p class="hint">
        A department cannot move under itself or one of its own sub-departments. It cannot be
        deleted while anything still refers to it: positions, people, records. The message says
        what.
      </p>
    </section>
    ${poss.length
      ? html`<section class="panel" aria-labelledby="h-posedit">
          <h2 id="h-posedit">Change or remove a position</h2>
          <form id="f-pos-edit" class="stack" novalidate>
            ${field({
              id: "pe-id",
              name: "id",
              label: "Position",
              required: true,
              options: [{ value: "", label: "Choose a position" }, ...poss],
            })}
            ${field({ id: "pe-title", name: "title", label: "New title (leave empty to keep it)" })}
            ${field({
              id: "pe-dept",
              value: "__keep",
              name: "department_id",
              label: "Department",
              options: [{ value: "__keep", label: "(keep as it is)" }, ...depts],
            })}
            ${field({
              id: "pe-rep",
              value: "__keep",
              name: "reports_to",
              label: "Reports to",
              options: [
                { value: "__keep", label: "(keep as it is)" },
                { value: "", label: "(nobody: no reporting line)" },
                ...poss,
              ],
            })}
            <div class="actions">
              <button class="btn" type="submit">Save changes</button> ${btn(
                "Delete this position",
                "pos-delete",
                {},
                "btn btn-danger",
              )}
            </div>
          </form>
          <p class="hint">
            A position cannot report to itself or to someone who reports to it. A position that has
            employees cannot move to another department.
          </p>
        </section>`
      : ""}`;
}
export function wireOrgEdit(root, api, ctx, structure) {
  const P = PC(ctx.company),
    val = (id) => root.querySelector(id)?.value ?? "";
  const body = (pairs) =>
    Object.fromEntries(pairs.filter(([, v]) => v !== "__keep" && v !== undefined));
  onSubmit(root, "#f-dept-edit", async (d) => {
    if (!d.id) throw new Error("Choose a department.");
    const cur = structure.find((x) => x.id === d.id) || {};
    if (
      d.parent_id &&
      d.parent_id !== "__keep" &&
      h.descendantDepartments(structure, d.id).has(d.parent_id)
    )
      throw new Error(
        "A department cannot be part of itself or of one of its own sub-departments.",
      );
    const b = body([
      ["name", d.name.trim() ? d.name.trim() : undefined],
      ["parent_id", d.parent_id === "" ? null : d.parent_id],
    ]);
    const changes = h.changedFields({ name: cur.name, parent_id: cur.parent_id }, b);
    if (!Object.keys(changes).length) throw new Error("Nothing is different from what is saved.");
    await api.put(`${P}/departments/${enc(d.id)}`, changes);
    toast("Department saved.");
    ctx.refresh();
  });
  onSubmit(root, "#f-pos-edit", async (d) => {
    if (!d.id) throw new Error("Choose a position.");
    const cur =
      structure
        .flatMap((x) => (x.positions || []).map((p) => ({ ...p, department_id: x.id })))
        .find((p) => p.id === d.id) || {};
    if (
      d.reports_to &&
      d.reports_to !== "__keep" &&
      h.reportingChain(structure, d.id).has(d.reports_to)
    )
      throw new Error("A position cannot report to itself or to someone who reports to it.");
    const b = body([
      ["title", d.title.trim() ? d.title.trim() : undefined],
      ["department_id", d.department_id],
      ["reports_to", d.reports_to === "" ? null : d.reports_to],
    ]);
    const changes = h.changedFields(
      { title: cur.title, department_id: cur.department_id, reports_to: cur.reports_to },
      b,
    );
    if (!Object.keys(changes).length) throw new Error("Nothing is different from what is saved.");
    await api.put(`${P}/positions/${enc(d.id)}`, changes);
    toast("Position saved.");
    ctx.refresh();
  });
  wireActions(
    root,
    {
      "dept-delete": async () => {
        const id = val("#de-id");
        if (!id) throw new Error("Choose a department first.");
        const name = structure.find((x) => x.id === id)?.name || "this department";
        if (
          !(await confirmAction(`Delete ${name}? This cannot be undone.`, {
            confirmText: "Delete department",
          }))
        )
          return false;
        await api.del(`${P}/departments/${enc(id)}`);
        return "Department deleted.";
      },
      "pos-delete": async () => {
        const id = val("#pe-id");
        if (!id) throw new Error("Choose a position first.");
        const p = structure.flatMap((x) => x.positions || []).find((x) => x.id === id);
        if (
          !(await confirmAction(`Delete ${p?.title || "this position"}? This cannot be undone.`, {
            confirmText: "Delete position",
          }))
        )
          return false;
        await api.del(`${P}/positions/${enc(id)}`);
        return "Position deleted.";
      },
    },
    { onDone: () => ctx.refresh() },
  );
}

// ============================================================================================ FE-AI-02: flag an answer
export const flagButton = (turnId) =>
  btn("Flag this answer", "flag", { turn: turnId }, "btn btn-quiet");
export function wireFlag(root, api) {
  wireActions(root, {
    flag: async (d) => {
      const t = await askText("Flag this answer for a person to review", {
        label: "What was wrong with it?",
        multiline: true,
        confirmText: "Flag it",
        check: h.flagProblem,
      });
      if (t === null) return false;
      await api.post(`/ai/turns/${enc(d.turn)}/flag`, { reason: t });
      return "Flagged. A person will review it. You can keep reading the answer meanwhile.";
    },
  });
}

// ============================================================================================ FE-AI-04: the assistants' own switch
export function killSwitchPanel(status, budget) {
  const on = status?.enabled !== false;
  return html`<section class="panel" aria-labelledby="h-kill">
    <h2 id="h-kill">Assistants on or off ${on ? badge("on", "good") : badge("off", "bad")}</h2>
    ${on
      ? html`<p class="hint">
          Switching the assistants off stops every AI answer for the whole institution at once.
          Students and staff still get the rule-based helpers. Answers already held for review stay
          held. A reason is needed and goes on the audit trail.
        </p>`
      : notice(
          "error",
          "The assistants are switched off for the institution. Nobody gets an AI answer until they are switched on again.",
        )}
    ${isStopped(budget)
      ? notice(
          "info",
          "The monthly limit is also set to zero (an earlier way of stopping them). Set a limit below before relying on them after you switch them on.",
        )
      : ""}
    <div class="actions">
      ${on
        ? btn("Switch the assistants off", "ai-off", {}, "btn btn-danger")
        : btn("Switch the assistants on", "ai-on")}
    </div>
  </section>`;
}
export function wireKillSwitch(root, api, ctx) {
  wireActions(
    root,
    {
      "ai-off": async () => {
        const t = await askText("Switch every assistant off?", {
          label: "Reason",
          confirmText: "Switch them off",
          danger: true,
          check: (v) => h.reasonProblem(v),
        });
        if (t === null) return false;
        await api.put("/ai/enabled", h.killBody(false, t));
        return "The assistants are off.";
      },
      "ai-on": async () => {
        await api.put("/ai/enabled", h.killBody(true));
        return "The assistants are on again.";
      },
    },
    { onDone: () => ctx.refresh() },
  );
}
export const aiOffNotice = (status) =>
  status && status.enabled === false
    ? notice(
        "info",
        "The assistants are switched off for your institution at the moment. The rule-based helpers still work.",
      )
    : "";

// ============================================================================================ FE-ACC-13: reviewer sign-off
export function signoffPanel({ c, review, signoffs, from, to, canReview }) {
  const failing = h.failingChecks(review),
    list = signoffs || [];
  return html`<section class="panel" aria-labelledby="h-so">
    <h2 id="h-so">Reviewer sign-off</h2>
    ${canReview
      ? html`${failing.length
            ? notice(
                "error",
                html`These checks fail, so the statements cannot be approved yet:
                  <ul>
                    ${failing.map((x) => html`<li>${x.item}</li>`)}
                  </ul>
                  You can still ask for changes.`,
              )
            : notice("success", "Every automatic check passes.")}
          <form id="f-so" class="stack" novalidate data-from="${from}" data-to="${to}">
            ${field({
              id: "so-dec",
              name: "decision",
              label: "Decision",
              required: true,
              options: [
                { value: "APPROVED", label: "Approve the statements" },
                { value: "CHANGES_REQUESTED", label: "Ask for changes" },
              ],
            })}
            ${field({
              id: "so-note",
              name: "note",
              type: "textarea",
              label: "Note",
              hint: "Needed when you ask for changes. Say what to fix. The sign-off records the checks as they are now, and it cannot be edited or removed later.",
            })}
            <div class="actions">
              <button class="btn btn-primary" type="submit">Record the sign-off</button>
            </div>
          </form>
          <p class="hint">
            The person who prepared the company's books, and anyone on its team, cannot review them.
          </p>`
      : html`<p class="hint">
          Your trainer or assessor reviews the statements and records the decision here.
        </p>`}
    ${table({
      caption: "Sign-offs",
      rows: list,
      emptyText: "Nobody has signed these statements off yet.",
      columns: [
        { label: "Recorded", rowHeader: true, render: (s) => dateTime(s.created_at) },
        { label: "Period", render: (s) => `${date(s.from_date)} to ${date(s.to_date)}` },
        { label: "Decision", render: (s) => badge(label(s.decision), h.signoffTone(s.decision)) },
        {
          label: "Checks",
          render: (s) =>
            s.all_ok ? "All passed" : `${(s.checks || []).filter((x) => !x.ok).length} failed`,
        },
        { label: "Note", render: (s) => s.note || "" },
        { label: "By", render: (s) => short(s.reviewer_id) },
      ],
    })}
  </section>`;
}
export function wireSignoff(root, api, ctx) {
  const P = PC(ctx.company);
  onSubmit(root, "#f-so", async (d, form) => {
    const body = h.signoffBody({
      from_date: form.dataset.from,
      to_date: form.dataset.to,
      decision: d.decision,
      note: d.note,
    });
    await api.post(`${P}/reports/statement-review/signoff`, body);
    toast(body.decision === "APPROVED" ? "Statements approved." : "Changes requested.");
    ctx.refresh();
  });
}

// ============================================================================================ FE-ACC-04: period stages and locks
export async function periods(ctx) {
  const { api, company: c, me, query } = ctx,
    P = PC(c);
  const staff = can(me, "accounting.manage"),
    mayUnlock = can(me, "accounting.unlock");
  const [pr, hist] = await Promise.all([
    api.get(`${P}/periods`, { limit: 200 }),
    api.listAll(`${P}/periods/lock-history`).catch(() => []),
  ]);
  const list = asItems(pr).sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
  const name = (id) => list.find((p) => p.id === id)?.name || short(id);
  const through = isIsoDate(query.through || "") ? query.through : "",
    ready = through ? h.lockableThrough(list, through) : [];
  const counts = (s) => list.filter((p) => h.periodStage(p) === s).length;
  return {
    title: "Period locks",
    company: c,
    tab: "periods",
    body: html`${pageHeader("Accounting periods and locks", {
        sub: "A period is open, closed or locked. Nothing can be posted into a closed or locked period. A closed period can be reopened; a locked one cannot, unless someone with the unlock permission gives a reason.",
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/accounts")}"
          >Chart of accounts</a
        >`,
      })}
      <dl class="stats">
        ${stat("Open", counts("OPEN"))}${stat("Closed", counts("CLOSED"))}${stat(
          "Locked",
          counts("LOCKED"),
        )}
      </dl>
      <section class="panel" aria-labelledby="h-pl">
        <h2 id="h-pl">Periods</h2>
        ${table({
          caption: "Accounting periods",
          rows: list,
          emptyText: "No periods have been created. Create them on the chart of accounts page.",
          columns: [
            { label: "Period", rowHeader: true, key: "name" },
            { label: "Starts", render: (p) => date(p.start_date) },
            { label: "Ends", render: (p) => date(p.end_date) },
            {
              label: "Stage",
              render: (p) => badge(label(h.periodStage(p)), h.stageTone(h.periodStage(p))),
            },
            {
              label: "Locked",
              render: (p) =>
                p.locked_at
                  ? html`${dateTime(p.locked_at)}${p.locked_by
                      ? html` by ${short(p.locked_by)}`
                      : ""}`
                  : "",
            },
            ...(staff
              ? [
                  {
                    label: "Change",
                    render: (p) => {
                      const a = h.periodActions(p, { staff, canUnlock: mayUnlock });
                      return a.length
                        ? html`${a.map(
                            (x) =>
                              html`${btn(
                                html`${x.text}${SR(p.name)}`,
                                "per-" + x.act,
                                { id: p.id, name: p.name },
                                x.danger ? "btn btn-quiet" : "btn btn-quiet",
                              )} `,
                          )}`
                        : h.periodStage(p) === "LOCKED"
                          ? html`<span class="muted">Needs the unlock permission</span>`
                          : "";
                    },
                  },
                ]
              : []),
          ],
        })}
        ${!mayUnlock && staff
          ? html`<p class="hint">Unlocking is kept for institution administrators.</p>`
          : ""}
      </section>
      ${staff
        ? html`<section class="panel" aria-labelledby="h-lt">
            <h2 id="h-lt">Lock everything up to a date</h2>
            <form
              class="inline-form"
              data-nav="#/c/${enc(c.id)}/periods"
              aria-label="Lock through a date"
            >
              ${field({
                id: "lt-date",
                name: "through",
                label: "Lock closed periods that end on or before",
                type: "date",
                value: through,
                required: true,
              })}<button class="btn" type="submit">Show which</button>
            </form>
            ${through
              ? ready.length
                ? html`<p>
                      These ${ready.length} closed period${ready.length === 1 ? "" : "s"} would be
                      locked: ${ready.map((p) => p.name).join(", ")}.
                    </p>
                    <div class="actions">
                      ${btn(
                        `Lock ${ready.length} period${ready.length === 1 ? "" : "s"}`,
                        "per-through",
                        { through },
                        "btn btn-danger",
                      )}
                    </div>`
                : notice(
                    "info",
                    "No closed period ends on or before that date. Close a period first; open periods are never locked this way.",
                  )
              : html`<p class="hint">
                  Year-end closing locks its own periods. Use this to lock earlier closed months in
                  one step.
                </p>`}
          </section>`
        : ""}
      <section class="panel" aria-labelledby="h-lh">
        <h2 id="h-lh">Lock history</h2>
        ${table({
          caption: "Locks and unlocks",
          rows: [...hist].sort((a, b) => String(b.at).localeCompare(String(a.at))),
          emptyText: "Nothing has been locked yet.",
          columns: [
            { label: "When", rowHeader: true, render: (r) => dateTime(r.at) },
            { label: "Period", render: (r) => name(r.period_id) },
            {
              label: "What",
              render: (r) =>
                badge(
                  r.action === "LOCK" ? "locked" : "unlocked",
                  r.action === "LOCK" ? "bad" : "warn",
                ),
            },
            { label: "By", render: (r) => short(r.by_user) },
            { label: "Reason", render: (r) => r.reason || "" },
          ],
        })}
      </section>`,
    mount(root) {
      const reasonFor = (title, required, confirmText, danger = true) =>
        askText(title, {
          label: required ? "Reason" : "Reason (optional)",
          confirmText,
          danger,
          check: (v) => h.reasonProblem(v, { required }),
        });
      wireActions(
        root,
        {
          "per-close": async (d) => {
            if (
              !(await confirmAction(
                `Close ${d.name}? No one can post into it while it is closed.`,
                { confirmText: "Close period", danger: false },
              ))
            )
              return false;
            await api.post(`${P}/periods/${enc(d.id)}/close`, {});
            return `${d.name} is closed.`;
          },
          "per-reopen": async (d) => {
            await api.post(`${P}/periods/${enc(d.id)}/reopen`, {});
            return `${d.name} is open again.`;
          },
          "per-lock": async (d) => {
            const t = await reasonFor(
              `Lock ${d.name}? It can no longer be reopened.`,
              false,
              "Lock it",
            );
            if (t === null) return false;
            await api.post(`${P}/periods/${enc(d.id)}/lock`, t ? { reason: t } : {});
            return `${d.name} is locked.`;
          },
          "per-unlock": async (d) => {
            const t = await reasonFor(
              `Unlock ${d.name}? It stays closed, and the reason goes on the lock history.`,
              true,
              "Unlock it",
            );
            if (t === null) return false;
            await api.post(`${P}/periods/${enc(d.id)}/unlock`, { reason: t });
            return `${d.name} is unlocked and still closed.`;
          },
          "per-through": async (d) => {
            if (
              !(await confirmAction(
                `Lock every closed period that ends on or before ${date(d.through)}? Locked periods cannot be reopened.`,
                { confirmText: "Lock them" },
              ))
            )
              return false;
            const r = await api.post(`${P}/periods/lock-through`, { through_date: d.through });
            ctx.nav(`#/c/${enc(c.id)}/periods`);
            return `${(r.locked || []).length} period(s) locked.`;
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}

// ============================================================================================ FE-INV-05: transfers, damaged stock, obsolete stock
export async function inventoryMoves(ctx) {
  const { api, company: c, query } = ctx,
    P = PC(c);
  const asOf = isIsoDate(query.as_of || "") ? query.as_of : today(),
    idle = query.idle_days || "180",
    idleErr = h.idleDaysProblem(idle);
  const [transfers, products, whs, damaged, obsolete] = await Promise.all([
    api.listAll(`${P}/inventory/transfers`),
    api.listAll(`${P}/products`).catch(() => []),
    api.listAll(`${P}/records`, { kind: "warehouse" }).catch(() => []),
    api.listAll(`${P}/records`, { kind: "damaged_goods" }).catch(() => []),
    idleErr
      ? Promise.resolve(null)
      : api
          .get(`${P}/inventory/obsolete`, { as_of: asOf, idle_days: idle })
          .catch((e) => ({ error: e.detail || e.message })),
  ]);
  const stocked = products.filter((p) => (p.kind || "PRODUCT") === "PRODUCT"),
    pn = (id) => {
      const p = products.find((x) => x.id === id);
      return p ? `${p.sku} ${p.name}` : short(id);
    };
  const wn = (id) => {
    const w = whs.find((x) => x.id === id);
    return w ? `${w.data.code} ${w.data.name}` : short(id);
  };
  const whOpts = whs.map((w) => ({ value: w.id, label: `${w.data.code} ${w.data.name}` }));
  const tf = [
    {
      name: "product",
      label: "Product",
      type: "lookup",
      required: true,
      options: stocked.map((p) => ({
        value: p.id,
        label: `${p.sku} ${p.name} (${p.stock_qty ?? 0} in stock)`,
      })),
    },
    { name: "qty", label: "Quantity", type: "number", required: true, min: 1 },
    {
      name: "from_warehouse",
      label: "From warehouse",
      type: "select",
      required: true,
      options: whOpts,
    },
    {
      name: "to_warehouse",
      label: "To warehouse",
      type: "select",
      required: true,
      options: whOpts,
    },
  ];
  const ready = h.damageReady(damaged),
    obs = obsolete && !obsolete.error ? h.obsoleteTotals(obsolete, c.currency) : null;
  return {
    title: "Stock movements",
    company: c,
    tab: "inventory-moves",
    body: html`${pageHeader("Transfers, damaged and obsolete stock", {
        sub: "Move stock between warehouses, write assessed damaged stock off, and see which stock has stopped selling.",
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/stock-checks")}"
            >Stock checks</a
          >
          <a class="btn btn-quiet" href="${companyHref(c.id, "/inventory")}">Inventory</a>`,
      })}
      <section class="panel" aria-labelledby="h-tr">
        <h2 id="h-tr">Warehouse transfers (${transfers.length})</h2>
        ${table({
          caption: "Warehouse transfers",
          rows: transfers,
          emptyText: "No transfers yet.",
          columns: [
            { label: "Product", rowHeader: true, render: (r) => pn(r.data.product) },
            { label: "Quantity", num: true, render: (r) => r.data.qty },
            { label: "From", render: (r) => wn(r.data.from_warehouse) },
            { label: "To", render: (r) => wn(r.data.to_warehouse) },
            { label: "Status", render: (r) => statusBadge(r.status) },
            {
              label: "Next",
              render: (r) =>
                html`${h
                  .transferNext(r.status)
                  .map(
                    ([act, text]) =>
                      html`${btn(
                        html`${text}${SR(pn(r.data.product))}`,
                        "tr-" + act,
                        { id: r.id, name: pn(r.data.product) },
                        "btn btn-quiet",
                      )} `,
                  )}`,
            },
          ],
        })}
        <p class="hint">
          Sending takes the stock out of the source warehouse. Receiving brings it into the
          destination. Both steps are kept on the transfer.
        </p>
      </section>
      ${whs.length >= 2
        ? panelForm({
            id: "f-tr",
            title: "Request a transfer",
            fields: tf,
            currency: c.currency,
            submitText: "Request transfer",
            hint: "The quantity cannot be more than the stock on hand, the source warehouse must already hold it, and the two warehouses must differ.",
          })
        : notice(
            "info",
            html`A transfer needs two warehouses. Add them in
              <a href="${companyHref(c.id, "/records")}">Records</a> (kind: warehouse).`,
          )}
      <section class="panel" aria-labelledby="h-dg">
        <h2 id="h-dg">Damaged stock waiting to be written off (${ready.length})</h2>
        ${table({
          caption: "Damaged stock that has been assessed",
          rows: ready,
          emptyText:
            "Nothing assessed is waiting. Report and assess damage in Records (kind: damaged goods).",
          columns: [
            { label: "Product", rowHeader: true, render: (r) => pn(r.data.product) },
            { label: "Quantity", num: true, render: (r) => r.data.qty },
            { label: "Cause", render: (r) => r.data.cause || "" },
            { label: "Reported by", render: (r) => short(r.created_by) },
            {
              label: "Write off",
              render: (r) =>
                btn(
                  html`Write off${SR(pn(r.data.product))}`,
                  "dg-off",
                  { id: r.id, name: pn(r.data.product), qty: r.data.qty },
                  "btn btn-quiet",
                ),
            },
          ],
        })}
        <p class="hint">
          A write-off posts to the ledger. A different person from the one who reported the damage
          must do it; the server refuses the same person.
        </p>
      </section>
      <section class="panel" aria-labelledby="h-ob">
        <h2 id="h-ob">Obsolete stock</h2>
        <form
          class="inline-form"
          data-nav="#/c/${enc(c.id)}/inventory-moves"
          aria-label="Obsolete stock report"
        >
          ${field({
            id: "ob-date",
            name: "as_of",
            label: "As at",
            type: "date",
            value: asOf,
            required: true,
          })}${field({
            id: "ob-idle",
            name: "idle_days",
            label: "No dispatch for (days)",
            type: "number",
            value: idle,
            required: true,
            attrs: ' inputmode="numeric" min="1" max="3650"',
          })}<button class="btn" type="submit">Show</button>
        </form>
        ${idleErr
          ? notice("error", idleErr)
          : obsolete?.error
            ? notice("error", obsolete.error)
            : html`${obs && obs.items
                ? html`<dl class="stats">
                    ${stat("Items", obs.items)}${stat("Stock value", obs.value)}${stat(
                      "Suggested provision",
                      obs.provision,
                    )}
                  </dl>`
                : ""}
              ${table({
                caption: "Stock with no dispatch",
                rows: obsolete?.items || [],
                emptyText: "No stock has been idle that long.",
                columns: [
                  {
                    label: "Product",
                    rowHeader: true,
                    render: (r) => `${r.sku} ${pn(r.product).replace(r.sku, "").trim()}`,
                  },
                  { label: "Quantity", num: true, key: "qty" },
                  { label: "Value", num: true, render: (r) => money(r.value_minor, c.currency) },
                  { label: "Idle days", num: true, key: "idle_days" },
                  {
                    label: "Provision",
                    num: true,
                    render: (r) =>
                      `${r.suggested_provision_pct}% (${money(r.suggested_provision_minor, c.currency)})`,
                  },
                ],
              })}`}
        <p class="hint">
          The provision is a suggestion: 25% once stock has been idle for the days you chose, 50% at
          twice that. Nothing is posted by this report.
        </p>
      </section>`,
    mount(root) {
      if (whs.length >= 2)
        mountForm(root, "#f-tr", tf, c.currency, async (b) => {
          const body = h.transferBody(b);
          await api.post(`${P}/inventory/transfers`, body);
          toast("Transfer requested.");
          ctx.refresh();
        });
      wireActions(
        root,
        {
          "tr-send": async (d) => {
            if (
              !(await confirmAction(
                `Send the transfer of ${d.name}? The stock leaves the source warehouse now.`,
                { confirmText: "Send", danger: false },
              ))
            )
              return false;
            await api.post(`${P}/inventory/transfers/${enc(d.id)}/send`, {});
            return "Sent. The stock is in transit.";
          },
          "tr-receive": async (d) => {
            if (
              !(await confirmAction(
                `Receive ${d.name}? The stock arrives in the destination warehouse now.`,
                { confirmText: "Receive", danger: false },
              ))
            )
              return false;
            await api.post(`${P}/inventory/transfers/${enc(d.id)}/receive`, {});
            return "Received.";
          },
          "dg-off": async (d) => {
            const t = await askText(`Write off ${d.qty} of ${d.name}?`, {
              label: "Date of the write-off (YYYY-MM-DD)",
              value: today(),
              confirmText: "Write off",
              danger: true,
              check: (v) => (isIsoDate(v) ? "" : "Enter a real date as YYYY-MM-DD."),
            });
            if (t === null) return false;
            await api.post(`${P}/inventory/damaged/${enc(d.id)}/write-off`, { date: t });
            return "Written off and posted to the ledger.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}

// ============================================================================================ FE-ATT-01: placements
const supLabel = (s, employers) =>
  `${s.data.name} (${employers.find((e) => e.id === s.data.employer)?.data?.name || "employer"})`;
export async function attachments(ctx) {
  const { api, me, query } = ctx,
    staff = h.isStaff(me),
    student = me.role === "student";
  const st = h.PLACEMENT_STATUSES.includes(query.status) ? query.status : "";
  const [placements, employers, supervisors, opps, students] = await Promise.all([
    api.listAll("/attachments/placements", st ? { status: st } : {}),
    api.listAll("/attachments/employers").catch(() => []),
    staff
      ? api.listAll("/institution-records", { kind: "supervisor" }).catch(() => [])
      : Promise.resolve([]),
    api
      .listAll("/institution-records", { kind: "placement_opportunity", status: "OPEN" })
      .catch(() => []),
    staff ? api.listAll("/students").catch(() => []) : Promise.resolve([]),
  ]);
  const empOpts = employers
    .filter((e) => e.status !== "SUSPENDED")
    .map((e) => ({ value: e.id, label: e.data?.name || short(e.id) }));
  const pf = [
    ...(staff
      ? [
          {
            name: "student",
            label: "Student",
            type: "lookup",
            required: true,
            options: students.map((s) => ({
              value: s.id,
              label: s.name || s.email || short(s.id),
            })),
          },
        ]
      : []),
    { name: "employer", label: "Employer", type: "select", required: true, options: empOpts },
    {
      name: "supervisor",
      label: "Supervisor at the employer (optional)",
      type: "select",
      options: supervisors.map((s) => ({ value: s.id, label: supLabel(s, employers) })),
    },
    {
      name: "opportunity",
      label: "Advertised opportunity (optional)",
      type: "select",
      options: opps.map((o) => ({ value: o.id, label: o.data.title })),
    },
    { name: "start_date", label: "Start date", type: "date", required: true },
    { name: "end_date", label: "End date", type: "date", required: true },
    { name: "hours_per_week", label: "Hours per week (optional)", type: "decimal" },
  ];
  const pending = supervisors.filter((s) => !s.data.user);
  const sf = [
    {
      name: "supervisor",
      label: "Supervisor",
      type: "select",
      required: true,
      options: pending.map((s) => ({
        value: s.id,
        label: `${supLabel(s, employers)}, ${s.data.email}`,
      })),
    },
    {
      name: "password",
      label: "Starting password",
      type: "text",
      required: true,
      hint: "At least 10 characters with upper case, lower case and a digit. Give it to them in person; they should change it at first sign-in.",
    },
  ];
  return {
    title: "Industrial attachment",
    nav: "attachment",
    body: html`${pageHeader("Industrial attachment", {
        sub: student
          ? "Your placements with employers, and the logbook and hours that go with them."
          : "Placements across the institution.",
        actions:
          me.role === "employer_supervisor"
            ? html`<a class="btn" href="#/employer">Your inbox</a>`
            : html`<a class="btn btn-quiet" href="#/employer">Employer inbox</a>`,
      })}
      <nav aria-label="Filter by status">
        <ul class="inline">
          <li><a class="btn${st ? " btn-quiet" : ""}" href="#/attachments">All</a></li>
          ${h.PLACEMENT_STATUSES.map(
            (s) =>
              html`<li>
                <a class="btn${st === s ? "" : " btn-quiet"}" href="#/attachments?status=${s}"
                  >${label(s)}</a
                >
              </li>`,
          )}
        </ul>
      </nav>
      <section class="panel" aria-labelledby="h-pl">
        <h2 id="h-pl">Placements (${placements.length})</h2>
        ${table({
          caption: "Placements",
          rows: placements,
          emptyText: student ? "You have no placements yet. Propose one below." : "No placements.",
          columns: [
            {
              label: "Placement",
              rowHeader: true,
              render: (p) =>
                html`<a href="#/attachments/${enc(p.id)}"
                  >${h.placementTitle(p, { employers, students })}</a
                >`,
            },
            { label: "From", render: (p) => date(p.data.start_date) },
            { label: "To", render: (p) => date(p.data.end_date) },
            { label: "Hours a week", num: true, render: (p) => p.data.hours_per_week ?? "" },
            { label: "Status", render: (p) => statusBadge(p.status) },
          ],
        })}
      </section>
      ${student ? suggestionsPanel() : ""}
      ${empOpts.length
        ? panelForm({
            id: "f-pl",
            title: student ? "Propose a placement" : "Propose a placement for a student",
            fields: pf,
            currency: "KES",
            submitText: "Propose placement",
            hint: "A placement starts as proposed. A member of staff approves it (never the person who proposed it), then it is started.",
          })
        : notice(
            "info",
            html`No employer is registered and available. Employers are added in
              <a href="#/registers">Registers</a> by staff.`,
          )}
      ${can(me, "user.manage")
        ? panelForm({
            id: "f-sup",
            title: "Give a registered supervisor a sign-in",
            fields: sf,
            currency: "KES",
            submitText: "Create the sign-in",
            hint: pending.length
              ? "The supervisor signs in with the e-mail address on their record and sees only the placements that name them."
              : "Every registered supervisor already has a sign-in, or none is registered yet. Supervisors are added in Registers.",
          })
        : ""}`,
    mount(root) {
      if (student) mountSuggestions(root, api, me);
      mountForm(root, "#f-pl", pf, "KES", async (b) => {
        const body = h.placementBody({ ...b, student: student ? me.user_id : b.student });
        const r = await api.post("/attachments/placements", body);
        toast("Placement proposed.");
        ctx.nav(`#/attachments/${enc(r.id)}`);
      });
      if (can(me, "user.manage"))
        mountForm(root, "#f-sup", sf, "KES", async (b) => {
          const p = h.passwordProblem(b.password);
          if (p) throw new Error(p);
          await api.post(`/attachments/supervisors/${enc(b.supervisor)}/account`, {
            password: b.password,
          });
          toast("The supervisor can now sign in.");
          ctx.refresh();
        });
    },
  };
}

const SECTION = [
  ["attendance_log", "Hours logged"],
  ["logbook_entry", "Logbook"],
  ["placement_task", "Tasks"],
  ["placement_incident", "Incidents"],
  ["supervisor_assessment", "Supervisor assessment"],
  ["employer_feedback", "Employer feedback"],
];
const recordSummary = (r) => {
  const d = r.data || {};
  switch (r.kind) {
    case "attendance_log":
      return `${date(d.date)}: ${d.hours} hours${d.note ? `. ${d.note}` : ""}`;
    case "logbook_entry":
      return `${date(d.date)}: ${d.activities}${d.learning ? ` (learned: ${d.learning})` : ""}`;
    case "placement_task":
      return `${d.title}${d.due_date ? `, due ${date(d.due_date)}` : ""}${d.description ? `. ${d.description}` : ""}`;
    case "placement_incident":
      return `${date(d.date)} (${label(d.severity)}): ${d.description}`;
    case "supervisor_assessment":
      return `${(d.ratings || []).map((x) => `${x.criterion} ${x.rating}/5`).join(", ")}${d.comments ? `. ${d.comments}` : ""}`;
    case "employer_feedback":
      return `${d.rating}/5. ${d.comments}`;
    default:
      return "";
  }
};

export async function placementDetail(ctx) {
  const { api, me, params } = ctx,
    pid = params.pid,
    staff = h.isStaff(me),
    role = me.role,
    Pp = `/attachments/placements/${enc(pid)}`;
  const [s, employers, ...recs] = await Promise.all([
    api.get(`${Pp}/summary`),
    api.listAll("/attachments/employers").catch(() => []),
    ...SECTION.map(([k]) => api.listAll(`${Pp}/${k}`).catch(() => [])),
  ]);
  const extras = await loadPlacementExtras(api, Pp);
  const p = s.placement,
    status = p.status,
    byKind = Object.fromEntries(SECTION.map(([k], i) => [k, recs[i]]));
  const actions = h.placementActions(status, role),
    gaps = status === "ACTIVE" ? h.summaryGaps(s) : [],
    share = h.verifiedShare(s),
    active = status === "ACTIVE";
  const sup = role === "employer_supervisor",
    mayLog = active && (role === "student" || staff),
    maySup = active && (sup || staff),
    mayTask = active && (sup || staff);
  const moves = (r) => h.recordMoves(r.kind, r.status, role);
  const recTable = ([k, title]) =>
    html`<section class="panel" aria-labelledby="h-${k}">
      <h2 id="h-${k}">${title} (${byKind[k].length})</h2>
      ${table({
        caption: title,
        rows: byKind[k],
        emptyText: "Nothing yet.",
        columns: [
          { label: "What", rowHeader: true, render: recordSummary },
          { label: "Status", render: (r) => statusBadge(r.status) },
          {
            label: "Move on",
            render: (r) =>
              html`${moves(r).map(
                (m) =>
                  html`${btn(
                    html`${m.text}${SR(label(k))}`,
                    "rec-move",
                    { id: r.id, path: m.path, reason: m.reason ? "1" : "", name: m.text },
                    m.danger ? "btn btn-quiet" : "btn btn-quiet",
                  )} `,
              )}${k === "placement_incident" && r.status === "REPORTED" && (staff || sup)
                ? btn("Start investigating", "inc-investigate", { id: r.id }, "btn btn-quiet")
                : ""}`,
          },
        ],
      })}
    </section>`;
  const attF = [
    { name: "date", label: "Date", type: "date", required: true, value: "today" },
    { name: "hours", label: "Hours worked", type: "decimal", required: true },
    { name: "note", label: "Note (optional)", type: "text" },
  ];
  const logF = [
    { name: "date", label: "Date", type: "date", required: true, value: "today" },
    { name: "activities", label: "What you did", type: "textarea", required: true },
    { name: "learning", label: "What you learned (optional)", type: "textarea" },
  ];
  const incF = [
    { name: "date", label: "Date", type: "date", required: true, value: "today" },
    {
      name: "severity",
      label: "How serious",
      type: "select",
      required: true,
      options: ["LOW", "MEDIUM", "HIGH"].map((v) => ({ value: v, label: label(v) })),
    },
    { name: "description", label: "What happened", type: "textarea", required: true },
  ];
  const taskF = [
    { name: "title", label: "Task", type: "text", required: true },
    { name: "description", label: "Details (optional)", type: "textarea" },
    { name: "due_date", label: "Due date (optional)", type: "date" },
  ];
  const asmF = [
    {
      name: "ratings",
      label: "Ratings",
      type: "textarea",
      required: true,
      hint: "One per line: the criterion, a comma, then a rating from 1 (weak) to 5 (excellent). For example: Punctuality, 4.",
    },
    { name: "comments", label: "Comments (optional)", type: "textarea" },
  ];
  const fbF = [
    {
      name: "rating",
      label: "Overall rating (1 to 5)",
      type: "select",
      required: true,
      options: [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) })),
    },
    { name: "comments", label: "Comments", type: "textarea", required: true },
  ];
  const title = h.placementTitle(p, { employers });
  return {
    title,
    nav: "attachment",
    body: html`${pageHeader(title, {
        sub: `${date(p.data.start_date)} to ${date(p.data.end_date)}${p.data.hours_per_week ? `, ${p.data.hours_per_week} hours a week` : ""}`,
        actions: html`<a class="btn btn-quiet" href="#/attachments">All placements</a>
          ${statusBadge(status)}`,
      })}
      <dl class="stats">
        ${stat("Hours logged", s.hours_logged)}${stat(
          "Hours verified",
          s.hours_verified,
          share === null ? "" : `${share}% of those logged`,
        )}${stat(
          "Logbook",
          Object.entries(s.logbook || {})
            .map(([k, n]) => `${n} ${label(k).toLowerCase()}`)
            .join(", ") || "none",
        )}${stat(
          "Tasks",
          Object.entries(s.tasks || {})
            .map(([k, n]) => `${n} ${label(k).toLowerCase()}`)
            .join(", ") || "none",
        )}${stat(
          "Incidents",
          Object.entries(s.incidents || {})
            .map(([k, n]) => `${n} ${label(k).toLowerCase()}`)
            .join(", ") || "none",
        )}
      </dl>
      ${actions.length
        ? html`<div class="actions">
            ${actions.map(
              (a) =>
                html`${btn(
                  a.text,
                  "pl-" + a.act,
                  { reason: a.reason ? "1" : "", name: a.text },
                  a.danger ? "btn btn-danger" : "btn btn-primary",
                )} `,
            )}
          </div>`
        : ""}
      ${gaps.length && staff
        ? html`<section class="panel" aria-labelledby="h-gap">
            <h2 id="h-gap">Before this placement can be completed</h2>
            <ul>
              ${gaps.map((g) => html`<li>${g}</li>`)}
            </ul>
            <p class="hint">
              The server checks these again when you complete the placement, and says what is
              missing if it refuses.
            </p>
          </section>`
        : ""}
      ${status === "PROPOSED" && !staff
        ? notice("info", "This placement is waiting for a member of staff to approve it.")
        : ""}${status === "APPROVED" && !staff
        ? notice("info", "Approved. Staff will start it when the placement begins.")
        : ""}
      ${SECTION.map(recTable)}
      ${mayLog
        ? panelForm({
            id: "f-att",
            title: "Log a day's hours",
            fields: attF,
            currency: "KES",
            submitText: "Log hours",
            hint: "The supervisor verifies each day.",
          })
        : ""}
      ${mayLog
        ? panelForm({
            id: "f-log",
            title: "Write a logbook entry",
            fields: logF,
            currency: "KES",
            submitText: "Save as draft",
            hint: "A draft can be changed. Submit it from the table above when it is ready for sign-off.",
          })
        : ""}
      ${active && (mayLog || maySup)
        ? panelForm({
            id: "f-inc",
            title: "Report an incident",
            fields: incF,
            currency: "KES",
            submitText: "Report incident",
          })
        : ""}
      ${mayTask
        ? panelForm({
            id: "f-task",
            title: "Assign a task",
            fields: taskF,
            currency: "KES",
            submitText: "Assign task",
          })
        : ""}
      ${maySup && !byKind.supervisor_assessment.length
        ? panelForm({
            id: "f-asm",
            title: "Supervisor assessment",
            fields: asmF,
            currency: "KES",
            submitText: "Submit assessment",
            hint: "Submitted once. It cannot be edited afterwards, and the placement cannot be completed without it.",
          })
        : ""}
      ${maySup && !byKind.employer_feedback.length
        ? panelForm({
            id: "f-fb",
            title: "Employer feedback",
            fields: fbF,
            currency: "KES",
            submitText: "Submit feedback",
            hint: "Submitted once.",
          })
        : ""}
      ${placementExtrasPanels(extras, { me, staff, status })} ${box("pl-result")}`,
    mount(root) {
      mountPlacementExtras(root, api, Pp, () => ctx.refresh());
      const add = (id, fields, path, build) =>
        mountForm(root, id, fields, "KES", async (b) => {
          await api.post(`${Pp}/${path}`, build ? build(b) : b);
          toast("Saved.");
          ctx.refresh();
        });
      add("#f-att", attF, "attendance", (b) => {
        const e = h.hoursProblem(b.hours);
        if (e) throw new Error(e);
        return { ...b, hours: Number(b.hours) };
      });
      add("#f-log", logF, "logbook");
      add("#f-inc", incF, "incidents");
      add("#f-task", taskF, "tasks");
      add("#f-asm", asmF, "assessment", (b) => ({
        ratings: h.parseRatings(b.ratings),
        ...(b.comments ? { comments: b.comments } : {}),
      }));
      add("#f-fb", fbF, "feedback", (b) => ({ rating: Number(b.rating), comments: b.comments }));
      wireActions(
        root,
        {
          "pl-approve": async () => {
            await api.post(`${Pp}/approve`, {});
            return "Approved.";
          },
          "pl-activate": async () => {
            if (
              !(await confirmAction("Start this placement now?", {
                confirmText: "Start placement",
                danger: false,
              }))
            )
              return false;
            await api.post(`${Pp}/activate`, {});
            return "The placement is active.";
          },
          "pl-complete": async () => {
            if (
              !(await confirmAction("Complete this placement? This is final.", {
                confirmText: "Complete placement",
                danger: false,
              }))
            )
              return false;
            await api.post(`${Pp}/complete`, {});
            return "The placement is complete.";
          },
          "pl-cancel": async () => {
            const t = await askText("Cancel this placement?", {
              label: "Reason",
              confirmText: "Cancel placement",
              danger: true,
              check: (v) => h.reasonProblem(v),
            });
            if (t === null) return false;
            await api.post(`${Pp}/cancel`, { reason: t });
            return "The placement is cancelled.";
          },
          "rec-move": async (d) => {
            let reason;
            if (d.reason) {
              reason = await askText(`${d.name}: give a reason`, {
                label: "Reason",
                confirmText: d.name,
                check: (v) => h.reasonProblem(v),
              });
              if (reason === null) return false;
            }
            await api.post(`/attachments/${h.movePath(d.path, d.id)}`, reason ? { reason } : {});
            return `${d.name}: done.`;
          },
          "inc-investigate": async (d) => {
            await api.post(`/institution-records/${enc(d.id)}/transition`, {
              to_status: "INVESTIGATING",
            });
            return "Marked as being investigated.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}

// ============================================================================================ FE-ATT-02: the supervisor's inbox
export async function employerInbox(ctx) {
  const { api, me } = ctx;
  const [inbox, employers] = await Promise.all([
    api.get("/employer/inbox"),
    api.listAll("/attachments/employers").catch(() => []),
  ]);
  const places = asItems(inbox.placements),
    groups = h.groupPending(inbox),
    tName = (id) => {
      const p = places.find((x) => x.id === id);
      return p ? h.placementTitle(p, { employers }) : short(id);
    };
  return {
    title: "Employer inbox",
    nav: "employer",
    body: html`${pageHeader("Employer inbox", {
        sub:
          me.role === "employer_supervisor"
            ? "The placements you supervise, and everything waiting for you."
            : "What waits for employer supervisors, across the placements you can see.",
        actions: html`<a class="btn btn-quiet" href="#/attachments">All placements</a>`,
      })}
      <section class="panel" aria-labelledby="h-wait">
        <h2 id="h-wait">Waiting for you (${(inbox.pending || []).length})</h2>
        ${groups.length
          ? groups.map(
              (g) =>
                html`<h3><a href="#/attachments/${enc(g.placement)}">${tName(g.placement)}</a></h3>
                  ${table({
                    caption: `Waiting on ${tName(g.placement)}`,
                    rows: g.rows,
                    columns: [
                      { label: "What", rowHeader: true, render: (r) => h.kindText(r.kind) },
                      { label: "Date", render: (r) => (r.date ? date(r.date) : "") },
                      { label: "Status", render: (r) => statusBadge(r.status) },
                      {
                        label: "Decide",
                        render: (r) =>
                          html`${h.pendingMoves(r).map(
                            (m) =>
                              html`${btn(
                                html`${m.text}${SR(h.kindText(r.kind))}`,
                                "ib-move",
                                {
                                  id: r.id,
                                  path: m.path,
                                  reason: m.reason ? "1" : "",
                                  name: m.text,
                                },
                                "btn btn-quiet",
                              )} `,
                          )}`,
                      },
                    ],
                  })}`,
            )
          : empty(
              "Nothing is waiting",
              "When a student logs hours, submits a logbook entry or finishes a task, it appears here.",
            )}
      </section>
      <section class="panel" aria-labelledby="h-my">
        <h2 id="h-my">Placements (${places.length})</h2>
        ${table({
          caption: "Placements",
          rows: places,
          emptyText: "No placements are linked to you yet.",
          columns: [
            {
              label: "Placement",
              rowHeader: true,
              render: (p) =>
                html`<a href="#/attachments/${enc(p.id)}"
                  >${h.placementTitle(p, { employers })}</a
                >`,
            },
            { label: "From", render: (p) => date(p.data.start_date) },
            { label: "To", render: (p) => date(p.data.end_date) },
            { label: "Status", render: (p) => statusBadge(p.status) },
          ],
        })}
        <p class="hint">
          Open a placement to submit your assessment and feedback, assign tasks, or report an
          incident.
        </p>
      </section>`,
    mount(root) {
      wireActions(
        root,
        {
          "ib-move": async (d) => {
            let reason;
            if (d.reason) {
              reason = await askText(`${d.name}: give a reason`, {
                label: "Reason",
                confirmText: d.name,
                check: (v) => h.reasonProblem(v),
              });
              if (reason === null) return false;
            }
            await api.post(`/attachments/${h.movePath(d.path, d.id)}`, reason ? { reason } : {});
            return `${d.name}: done.`;
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}
