// Batch 36: administration (users, programmes, units, cohorts, competencies, rubrics), company profile and creation, change password.
import { html } from "./html.js";
import { pageHeader, table, notice, statusBadge, can } from "./components.js";
import { toast, confirmAction } from "./dom.js";
import { label } from "./format.js";
import { companyHref } from "./layout.js";
import { panelForm, mountForm, wireActions } from "./forms.js";
import {
  roleChangePanel,
  wireRoleChange,
  userDevicesLink,
  devicesPanel,
  wireDevices,
} from "./view-batch46.js";

const enc = encodeURIComponent;
const ROLES = [
  "student",
  "trainer",
  "assessor",
  "qa",
  "employer_supervisor",
  "institution_admin",
].map((r) => ({ value: r, label: label(r) }));
const guard = (me, perm) => {
  if (!can(me, perm))
    throw Object.assign(new Error("forbidden"), {
      status: 403,
      detail: "Your role cannot open this page.",
    });
};
const shell = (title, body, mount) => ({ title, nav: "admin", body, mount });
const pw = (name, text, hint) => ({
  name,
  label: text,
  type: "text",
  required: true,
  hint,
  attrs: ' type="password" autocomplete="new-password"',
});

// Change your own password. Fields use real password inputs.
export async function changePassword(ctx) {
  const { api } = ctx;
  return {
    title: "Change password",
    nav: "security",
    body: html`${pageHeader("Change password", {
        sub: "Every other sign-in is ended. You stay signed in here.",
        actions: html`<a class="btn btn-quiet" href="#/security">Back</a>`,
      })}
      <form id="pw" class="stack" novalidate>
        <div class="field">
          <label for="pw-old">Current password<span class="req"> (required)</span></label
          ><input
            id="pw-old"
            name="old_password"
            type="password"
            autocomplete="current-password"
            required
          />
        </div>
        <div class="field">
          <label for="pw-new">New password<span class="req"> (required)</span></label
          ><input
            id="pw-new"
            name="new_password"
            type="password"
            autocomplete="new-password"
            required
            aria-describedby="pw-hint"
          />
          <p class="hint" id="pw-hint">
            At least 10 characters with a lowercase letter, an uppercase letter and a digit.
          </p>
        </div>
        <div class="field">
          <label for="pw-new2">New password again<span class="req"> (required)</span></label
          ><input id="pw-new2" name="again" type="password" autocomplete="new-password" required />
        </div>
        <div class="actions">
          <button class="btn btn-primary" type="submit">Change password</button>
        </div>
      </form>`,
    mount(root) {
      mountForm(
        root,
        "#pw",
        [
          { name: "old_password", label: "Current password", type: "text", required: true },
          { name: "new_password", label: "New password", type: "text", required: true },
          { name: "again", label: "New password again", type: "text", required: true },
        ],
        "KES",
        async (b) => {
          if (b.new_password !== b.again) throw new Error("The two new passwords do not match.");
          const r = await api.post("/auth/change-password", {
            old_password: b.old_password,
            new_password: b.new_password,
          });
          api.setToken(r.token);
          toast("Password changed.");
          ctx.nav("#/security");
        },
      );
    },
  };
}

// Company profile edit (name, industry, objectives, policies) and lifecycle (staff).
export async function companyEdit(ctx) {
  const { api, company: c, me } = ctx;
  const staff = can(me, "company.manage");
  const fields = [
    { name: "name", label: "Name", type: "text", required: true, value: c.name },
    { name: "industry", label: "Industry", type: "text", value: c.industry },
    { name: "objectives", label: "Objectives", type: "textarea", value: c.objectives },
    { name: "policies", label: "Policies", type: "textarea", value: c.policies },
  ];
  return {
    title: "Edit company",
    company: c,
    tab: "overview",
    body: html`${pageHeader("Company profile", {
      sub: `Status: ${label(c.status || "ACTIVE")}. Currency ${c.currency} cannot be changed.`,
      actions: html`<a class="btn btn-quiet" href="${companyHref(c.id)}">Back</a>`,
    })}
    ${panelForm({
      id: "co-ed",
      title: "Profile",
      fields,
      currency: c.currency,
      submitText: "Save profile",
      open: true,
    })}
    ${staff
      ? html`<section class="panel">
          <h2>Lifecycle</h2>
          <p class="hint">Suspending or archiving stops posting into the company.</p>
          <div class="actions">
            <button class="btn" type="button" data-act="suspend">Suspend</button>
            <button class="btn" type="button" data-act="reactivate">Reactivate</button>
            <button class="btn btn-danger" type="button" data-act="archive">Archive</button>
          </div>
        </section>`
      : ""}`,
    mount(root) {
      mountForm(root, "#co-ed", fields, c.currency, async (b) => {
        await api.put(`/companies/${enc(c.id)}`, b);
        ctx.session.companies.delete(c.id);
        ctx.session.list = null;
        toast("Profile saved.");
        ctx.refresh();
      });
      const ask = (t) => (typeof prompt === "function" ? prompt(t) : "") || "";
      wireActions(
        root,
        {
          suspend: async () => {
            const r = ask("Why is this company being suspended?");
            if (!r.trim()) return false;
            await api.post(`/companies/${enc(c.id)}/suspend`, { reason: r.trim() });
            return "Company suspended.";
          },
          reactivate: async () => {
            await api.post(`/companies/${enc(c.id)}/reactivate`, {});
            return "Company reactivated.";
          },
          archive: async () => {
            if (
              !(await confirmAction("Archiving makes the company read-only.", {
                confirmText: "Archive",
              }))
            )
              return false;
            const r = ask("Why is this company being archived?");
            if (!r.trim()) return false;
            await api.post(`/companies/${enc(c.id)}/archive`, { reason: r.trim() });
            return "Company archived.";
          },
        },
        {
          onDone: () => {
            ctx.session.companies.delete(c.id);
            ctx.refresh();
          },
        },
      );
    },
  };
}

// Create a company by hand (the existing /companies/new generates one from a seed).
export async function companyManual(ctx) {
  const { api, me } = ctx;
  guard(me, "company.create");
  const fields = [
    { name: "name", label: "Company name", type: "text", required: true },
    { name: "industry", label: "Industry", type: "text" },
    {
      name: "currency",
      label: "Currency code",
      type: "text",
      required: true,
      value: "KES",
      hint: "Three letters, for example KES or USD.",
    },
    { name: "objectives", label: "Objectives", type: "textarea" },
    { name: "policies", label: "Policies", type: "textarea" },
  ];
  return {
    title: "Create a company",
    nav: "companies",
    body: html`${pageHeader("Create a company", {
      sub: "Start with an empty company and build its books yourself. Load the default chart of accounts afterwards.",
      actions: html`<a class="btn btn-quiet" href="#/companies">Cancel</a>`,
    })}
    ${panelForm({
      id: "co-new",
      title: "Company details",
      fields,
      currency: "KES",
      submitText: "Create company",
      open: true,
    })}`,
    mount(root) {
      mountForm(root, "#co-new", fields, "KES", async (b) => {
        if (b.currency) b.currency = b.currency.toUpperCase();
        const r = await api.post("/companies", b);
        ctx.session.list = null;
        toast("Company created.");
        ctx.nav(companyHref(r.id));
      });
    },
  };
}

// Users: list, create, edit name/email, activate, reset password, end sessions.
export async function users(ctx) {
  const { api, me, query } = ctx;
  guard(me, "user.manage");
  const rows = await api.listAll("/users", { role: query.role });
  const who = query.devices ? rows.find((u) => u.id === query.devices) : null; // FE-AUTH-11: an administrator looks at one person's devices
  const theirDevices = who
    ? await api.get("/security/devices", { user_id: who.id }).catch(() => null)
    : null;
  const create = [
    { name: "name", label: "Name", type: "text", required: true },
    { name: "email", label: "E-mail", type: "text", required: true },
    {
      name: "role",
      label: "Role",
      type: "select",
      required: true,
      options: ROLES,
      value: "student",
    },
    {
      name: "password",
      label: "Starting password",
      type: "text",
      required: true,
      hint: "At least 10 characters with upper and lower case and a digit. Tell the person to change it.",
    },
  ];
  return shell(
    "Users",
    html`${pageHeader("Users", { sub: `${rows.length} in your institution` })}
    ${table({
      caption: "Users",
      rows,
      columns: [
        { label: "Name", rowHeader: true, key: "name" },
        { label: "E-mail", key: "email" },
        { label: "Role", render: (u) => label(u.role) },
        { label: "Status", render: (u) => statusBadge(u.active ? "ACTIVE" : "INACTIVE") },
        {
          label: "Actions",
          render: (u) =>
            html`<button
                class="btn btn-quiet"
                type="button"
                data-act="toggle"
                data-id="${u.id}"
                data-to="${u.active ? "0" : "1"}"
              >
                ${u.active ? "Deactivate" : "Activate"}<span class="sr-only"> ${u.name}</span>
              </button>
              <button class="btn btn-quiet" type="button" data-act="reset" data-id="${u.id}">
                Reset password<span class="sr-only"> for ${u.name}</span>
              </button>
              <button class="btn btn-quiet" type="button" data-act="revoke" data-id="${u.id}">
                End sessions<span class="sr-only"> of ${u.name}</span>
              </button>
              ${userDevicesLink(u)}`,
        },
      ],
    })}
    ${who && theirDevices
      ? html`<h2>${who.name}</h2>
          ${devicesPanel(theirDevices, { userId: who.id, mine: false })}`
      : ""}
    ${roleChangePanel(rows, me)}
    ${panelForm({
      id: "u-new",
      title: "Add a user",
      fields: create,
      currency: "KES",
      submitText: "Create user",
    })}`,
    (root) => {
      wireRoleChange(root, api, ctx, rows);
      if (who) wireDevices(root, api, ctx); // FE-ADM-01, FE-AUTH-11
      mountForm(root, "#u-new", create, "KES", async (b) => {
        await api.post("/users", b);
        toast("User created.");
        ctx.refresh();
      });
      wireActions(
        root,
        {
          toggle: async (d) => {
            await api.put(`/users/${enc(d.id)}/active`, { active: d.to === "1" });
            return "Updated.";
          },
          reset: async (d) => {
            const p =
              (typeof prompt === "function"
                ? prompt("New password for this person (10+ characters, upper, lower, digit):")
                : "") || "";
            if (!p) return false;
            await api.post(`/users/${enc(d.id)}/reset-password`, { new_password: p });
            return "Password reset. Their sessions were ended.";
          },
          revoke: async (d) => {
            if (
              !(await confirmAction("This signs the person out everywhere.", {
                confirmText: "End sessions",
              }))
            )
              return false;
            const r = await api.post(`/users/${enc(d.id)}/revoke-sessions`, {});
            return `${r.revoked} session(s) ended.`;
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  );
}

// Programmes, units, cohorts, competencies and rubrics.
export async function programmes(ctx) {
  const { api, me } = ctx;
  guard(me, "programme.manage");
  const progs = await api.listAll("/programmes");
  const units = (
    await Promise.all(
      progs.map((p) => api.listAll(`/programmes/${enc(p.id)}/units`).catch(() => [])),
    )
  ).flat();
  const pOpt = progs.map((p) => ({ value: p.id, label: `${p.code} ${p.name}` })),
    uOpt = units.map((u) => ({ value: u.id, label: `${u.code} ${u.name}` }));
  const specs = [
    {
      id: "p-new",
      title: "Add a programme",
      submit: "Add programme",
      fields: [
        { name: "code", label: "Code", type: "text", required: true },
        { name: "name", label: "Name", type: "text", required: true },
      ],
      call: (b) => api.post("/programmes", b),
    },
    {
      id: "u-newu",
      title: "Add a unit to a programme",
      submit: "Add unit",
      fields: [
        { name: "programme_id", label: "Programme", type: "select", required: true, options: pOpt },
        { name: "code", label: "Code", type: "text", required: true },
        { name: "name", label: "Name", type: "text", required: true },
      ],
      call: (b) =>
        api.post(`/programmes/${enc(b.programme_id)}/units`, { code: b.code, name: b.name }),
    },
    {
      id: "c-newc",
      title: "Add a cohort",
      submit: "Add cohort",
      fields: [
        { name: "programme_id", label: "Programme", type: "select", required: true, options: pOpt },
        { name: "name", label: "Name", type: "text", required: true },
      ],
      call: (b) => api.post(`/programmes/${enc(b.programme_id)}/cohorts`, { name: b.name }),
    },
    {
      id: "k-new",
      title: "Register a competency",
      submit: "Register competency",
      fields: [
        { name: "unit_id", label: "Unit", type: "select", required: true, options: uOpt },
        { name: "code", label: "Code", type: "text", required: true },
        { name: "title", label: "Title", type: "text", required: true },
        { name: "description", label: "Description", type: "textarea" },
        { name: "learning_outcome", label: "Learning outcome", type: "textarea" },
      ],
      call: (b) =>
        api.post(`/units/${enc(b.unit_id)}/competencies`, {
          code: b.code,
          title: b.title,
          description: b.description,
          learning_outcome: b.learning_outcome,
        }),
    },
  ];
  return shell(
    "Programmes and units",
    html`${pageHeader("Programmes, units and competencies")}
      ${table({
        caption: "Units",
        rows: units,
        emptyText: "No units yet.",
        columns: [
          { label: "Unit", rowHeader: true, render: (u) => `${u.code} ${u.name}` },
          {
            label: "Programme",
            render: (u) => progs.find((p) => p.id === u.programme_id)?.name || "",
          },
        ],
      })}
      ${specs.map((s) =>
        panelForm({
          id: s.id,
          title: s.title,
          fields: s.fields,
          currency: "KES",
          submitText: s.submit,
        }),
      )}
      <p>
        <a href="#/competencies">Competencies and their rubrics</a> are published from each
        competency's page (staff).
      </p>`,
    (root) => {
      for (const s of specs)
        mountForm(root, "#" + s.id, s.fields, "KES", async (b) => {
          await s.call(b);
          toast("Saved.");
          ctx.refresh();
        });
    },
  );
}
