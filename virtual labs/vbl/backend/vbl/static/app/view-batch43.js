// Batch 43: partial frontend rows finished over routes that already existed. Every rule stays on the server; these screens ask and show.
//   /c/:cid/journal-setup  FE-ACW-03   journal templates (create, apply to a draft, retire) and recurring journals (define, stop, generate drafts)
//   /c/:cid/projects       FE-ENT-03   project list, live status, status report (optionally filed)
//   /admin/cohorts         FE-ADM-01/04 create a cohort, put a student in a cohort
//   panels used by other pages: lmsLinkPanel (FE-INT-02), credentialPanel + resyncPanel (FE-INT-01),
//                               proposalsPanel (FE-AI-04), workloadPanel (FE-DASH-01), periodPanel (FE-ACC-04)
import { html, raw, esc } from "./html.js";
import { pageHeader, table, notice, stat, statusBadge, amount, empty, can } from "./components.js";
import { toast, confirmAction } from "./dom.js";
import { label, date, dateTime, today, money, toMinor } from "./format.js";
import { panelForm, mountForm, wireActions } from "./forms.js";
import { moneyProblem } from "./inputs.js";
import { parseAdjustLines } from "./view-batch42.js";
import { renderData } from "./view-batch41.js";

const enc = encodeURIComponent;
const PC = (c) => `/companies/${enc(c.id)}`;
const asItems = (r) => (Array.isArray(r) ? r : r?.items || []);
const recName = (r) =>
  r.data?.title || r.data?.name || r.data?.reference || r.data?.code || String(r.id).slice(0, 8);
const resultBox = (id) =>
  html`<div id="${id}" class="result" aria-live="polite" tabindex="-1"></div>`;
const showIn = (root, id, node) => {
  const el = root.querySelector("#" + id);
  if (el) {
    el.innerHTML = html`${node}`.toString();
    el.focus();
  }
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
const guard = (me, ...perms) => {
  if (!can(me, ...perms))
    throw Object.assign(new Error("forbidden"), {
      status: 403,
      detail: "Your role cannot open this page.",
    });
};

// ============================================================================================ pure helpers (the Node tests import these)
// "5200, D, 1500.00, memo" or "5200, D, , memo" (amount left blank = filled in when the template is used) -> template lines.
export function parseTemplateLines(text, currency = "KES") {
  const out = [];
  String(text || "")
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const l = raw.trim();
      if (!l) return;
      const m =
        /^([A-Za-z0-9._-]+)\s*[,;\t]\s*(D|C|DR|CR|debit|credit)\s*(?:[,;\t]\s*([\d,]*(?:\.\d+)?)\s*)?(?:[,;\t]\s*(.*))?$/i.exec(
          l,
        );
      if (!m)
        throw new Error(
          `Line ${i + 1}: write the account code, D or C, then an amount (or leave it empty), for example 5200, D, 1500.00`,
        );
      const txt = (m[3] || "").replace(/,/g, "");
      let minor = null;
      if (txt) {
        const p = moneyProblem(txt, currency);
        if (p) throw new Error(`Line ${i + 1}: ${p}`);
        minor = toMinor(txt, currency);
        if (minor <= 0) throw new Error(`Line ${i + 1}: the amount must be above zero.`);
      }
      out.push({
        account: m[1],
        side: /^d/i.test(m[2]) ? "debit" : "credit",
        amount_minor: minor,
        memo: (m[4] || "").trim(),
      });
    });
  if (out.length < 2) throw new Error("A template needs at least two lines.");
  return out;
}

// "2 = 1500.00" per line -> {"2": minor}; the number is the template line.
export function parseOverrides(text, currency = "KES") {
  const out = {};
  String(text || "")
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const l = raw.trim();
      if (!l) return;
      const m = /^(\d+)\s*[=:,]\s*([\d,]+(?:\.\d+)?)$/.exec(l);
      if (!m)
        throw new Error(
          `Line ${i + 1}: write the template line number, an equals sign and the amount, for example 2 = 1500.00`,
        );
      const txt = m[2].replace(/,/g, ""),
        p = moneyProblem(txt, currency);
      if (p) throw new Error(`Line ${i + 1}: ${p}`);
      out[m[1]] = toMinor(txt, currency);
    });
  return out;
}

export function templateLines(t) {
  if (Array.isArray(t.lines)) return t.lines;
  try {
    const v = JSON.parse(t.lines_json || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export const variableLines = (t) =>
  templateLines(t)
    .map((l, i) => ({ ...l, n: i + 1 }))
    .filter((l) => l.amount_minor === null || l.amount_minor === undefined);

// Workload: runs with a deadline, soonest first, clashes flagged.
export function workloadRows(items) {
  return [...(items || [])].sort(
    (a, b) =>
      (a.deadline ? 0 : 1) - (b.deadline ? 0 : 1) ||
      String(a.deadline || "").localeCompare(String(b.deadline || "")),
  );
}

// Project health in plain words from the status route.
export function projectHealth(s) {
  if (!s) return { tone: "neutral", text: "No status available" };
  const over = Number(s.spent_minor) > Number(s.budget_minor);
  const late = Number(s.milestones_overdue || 0) > 0;
  if (over || late)
    return {
      tone: "bad",
      text: [over ? "over budget" : "", late ? "milestones overdue" : ""]
        .filter(Boolean)
        .join(" and "),
    };
  if (Number(s.open_high_risks || 0) > 0 || Number(s.open_risks || 0) > 2)
    return { tone: "warn", text: "open risks need attention" };
  return { tone: "good", text: "on track" };
}

// ============================================================================================ FE-ACW-03: templates and recurring journals
export async function journalSetup(ctx) {
  const { api, company: c } = ctx,
    Pc = PC(c);
  const [tpls, recs] = await Promise.all([
    api.get(`${Pc}/journal-templates`, { limit: 200 }).catch(() => ({ items: [] })),
    api.get(`${Pc}/recurring-journals`, { limit: 200 }).catch(() => ({ items: [] })),
  ]);
  const T = asItems(tpls),
    R = asItems(recs),
    live = T.filter((t) => t.active);
  const LINES_HINT =
    "One per line: account code, D or C, amount, note. For example 5200, D, 1500.00, Rent. Leave the amount empty on a template line you will fill in each time.";
  const tplF = [
    { name: "name", label: "Template name", type: "text", required: true },
    { name: "description", label: "Description", type: "text" },
    { name: "lines_text", label: "Lines", type: "textarea", required: true, hint: LINES_HINT },
  ];
  const applyF = [
    {
      name: "template_id",
      label: "Template",
      type: "select",
      required: true,
      options: live.map((t) => ({ value: t.id, label: t.name })),
    },
    { name: "date", label: "Date", type: "date", required: true, value: "today" },
    {
      name: "overrides_text",
      label: "Amounts for lines left empty",
      type: "textarea",
      hint: "One per line: the template line number, then the amount. For example 2 = 1500.00. Not needed when every line has an amount.",
    },
    { name: "description", label: "Description (optional)", type: "text" },
  ];
  const recF = [
    { name: "name", label: "Name", type: "text", required: true },
    { name: "description", label: "Description", type: "text" },
    {
      name: "frequency",
      label: "How often",
      type: "select",
      required: true,
      options: ["WEEKLY", "MONTHLY", "QUARTERLY"].map((v) => ({ value: v, label: label(v) })),
    },
    { name: "start_date", label: "First date", type: "date", required: true, value: "today" },
    { name: "end_date", label: "Last date (optional)", type: "date" },
    {
      name: "lines_text",
      label: "Lines",
      type: "textarea",
      required: true,
      hint: "One per line: account code, D or C, amount. Debits must equal credits. For example 5200, D, 1500.00 then 1000, C, 1500.00.",
    },
  ];
  const genF = [
    {
      name: "as_of_date",
      label: "Make drafts for everything due up to",
      type: "date",
      required: true,
      value: "today",
    },
  ];
  const tplRow = (t) =>
    html`<li>
      ${statusBadge(t.active ? "ACTIVE" : "CLOSED")} <strong>${t.name}</strong>
      <span class="muted"
        >${templateLines(t).length}
        lines${variableLines(t).length ? `, ${variableLines(t).length} to fill in` : ""}</span
      >
      ${t.active ? btn("Retire", "tpl-off", { id: t.id, name: t.name }, "btn btn-quiet") : ""}
    </li>`;
  return {
    title: "Journal templates and recurring journals",
    company: c,
    tab: "journal-setup",
    body: html`${pageHeader("Journal templates and recurring journals", {
        sub: "Save an entry you make often, or have drafts made for you on a schedule. Nothing posts until a person approves the draft.",
        actions: html`<a class="btn btn-quiet" href="#/c/${enc(c.id)}/journals/drafts"
          >Open drafts</a
        >`,
      })}
      <div id="js-msg" aria-live="polite"></div>
      <section class="panel" aria-labelledby="h-tp">
        <h2 id="h-tp">Templates (${T.length})</h2>
        ${T.length
          ? html`<ul class="plain">
              ${T.map(tplRow)}
            </ul>`
          : html`<p class="hint">No templates yet.</p>`}
      </section>
      ${panelForm({
        id: "f-tpl",
        title: "Save a template",
        fields: tplF,
        currency: c.currency,
        submitText: "Save template",
      })}
      ${live.length
        ? panelForm({
            id: "f-apply",
            title: "Make a draft from a template",
            fields: applyF,
            currency: c.currency,
            submitText: "Make draft",
            hint: "The draft appears in Journals for approval. Lines left empty on the template need an amount here.",
          })
        : ""}
      <section class="panel" aria-labelledby="h-rc">
        <h2 id="h-rc">Recurring journals (${R.length})</h2>
        ${table({
          caption: "Recurring journals",
          rows: R,
          emptyText: "None yet.",
          columns: [
            { label: "Name", rowHeader: true, key: "name" },
            { label: "How often", render: (r) => label(r.frequency) },
            { label: "Next date", render: (r) => date(r.next_date) },
            { label: "Ends", render: (r) => (r.end_date ? date(r.end_date) : "no end") },
            { label: "Status", render: (r) => statusBadge(r.active ? "ACTIVE" : "CLOSED") },
            {
              label: "Action",
              render: (r) =>
                r.active
                  ? btn("Stop", "rec-stop", { id: r.id, name: r.name }, "btn btn-quiet")
                  : "",
            },
          ],
        })}
      </section>
      ${panelForm({
        id: "f-rec",
        title: "Define a recurring journal",
        fields: recF,
        currency: c.currency,
        submitText: "Save schedule",
      })}
      ${panelForm({
        id: "f-gen",
        title: "Make drafts for what is due",
        fields: genF,
        currency: c.currency,
        submitText: "Make drafts",
        hint: "Catches up every missed date. The drafts still need approval.",
      })}
      ${resultBox("js-result")}`,
    mount(root) {
      const say = (kind, text) => showIn(root, "js-result", notice(kind, text));
      mountForm(root, "#f-tpl", tplF, c.currency, async (b) => {
        await api.post(`${Pc}/journal-templates`, {
          name: b.name,
          description: b.description || "",
          lines: parseTemplateLines(b.lines_text, c.currency),
        });
        toast("Template saved.");
        ctx.refresh();
      });
      if (live.length)
        mountForm(root, "#f-apply", applyF, c.currency, async (b) => {
          const t = live.find((x) => x.id === b.template_id),
            over = parseOverrides(b.overrides_text, c.currency);
          for (const l of variableLines(t || {}))
            if (!(String(l.n) in over))
              throw new Error(
                `Line ${l.n} (${l.account}) has no amount on the template: enter it as ${l.n} = amount.`,
              );
          const body = { date: b.date };
          if (Object.keys(over).length) body.overrides = over;
          if (b.description) body.description = b.description;
          await api.post(`${Pc}/journal-templates/${enc(b.template_id)}/apply`, body);
          say("success", "Draft made. Open Journals for approval to review and post it.");
          toast("Draft made.");
        });
      mountForm(root, "#f-rec", recF, c.currency, async (b) => {
        const body = {
          name: b.name,
          description: b.description || b.name,
          frequency: b.frequency,
          start_date: b.start_date,
          lines: parseAdjustLines(b.lines_text, c.currency).map((l) => ({
            account: l.account,
            debit: l.debit,
            credit: l.credit,
            memo: l.memo,
          })),
        };
        if (b.end_date) body.end_date = b.end_date;
        await api.post(`${Pc}/recurring-journals`, body);
        toast("Schedule saved.");
        ctx.refresh();
      });
      mountForm(root, "#f-gen", genF, c.currency, async (b) => {
        const r = await api.post(`${Pc}/recurring-journals/generate`, { as_of_date: b.as_of_date });
        const n = (r?.draft_ids || []).length;
        say(
          n ? "success" : "info",
          n
            ? `${n} draft(s) made. Open Journals for approval to review them.`
            : "Nothing was due on that date.",
        );
      });
      wireActions(
        root,
        {
          "tpl-off": async (d) => {
            if (
              !(await confirmAction(`Retire the template "${d.name}"? It can no longer be used.`, {
                confirmText: "Retire",
              }))
            )
              return false;
            await api.post(`${Pc}/journal-templates/${enc(d.id)}/deactivate`, {});
            return "Template retired.";
          },
          "rec-stop": async (d) => {
            if (
              !(await confirmAction(`Stop "${d.name}"? No more drafts will be made.`, {
                confirmText: "Stop",
              }))
            )
              return false;
            await api.post(`${Pc}/recurring-journals/${enc(d.id)}/stop`, {});
            return "Schedule stopped.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}

// ============================================================================================ FE-ENT-03: projects
export async function projects(ctx) {
  const { api, company: c, query } = ctx,
    Pc = PC(c);
  const list = await api.listAll(`${Pc}/records`, { kind: "project" }).catch(() => []);
  const statuses = await Promise.all(
    list.map((p) => api.get(`${Pc}/projects/${enc(p.id)}/status`).catch(() => null)),
  );
  const rows = list.map((p, i) => ({ p, s: statuses[i], h: projectHealth(statuses[i]) }));
  const pick = query.project ? rows.find((r) => r.p.id === query.project) : null;
  const rep = [
    {
      name: "project",
      label: "Project",
      type: "select",
      required: true,
      options: list.map((p) => ({ value: p.id, label: recName(p) })),
      value: query.project || "",
    },
    { name: "as_of", label: "As of", type: "date", required: true, value: "today" },
    {
      name: "persist",
      label: "File the report in the company records",
      type: "bool",
      value: "false",
    },
  ];
  return {
    title: "Projects",
    company: c,
    tab: "projects",
    body: html`${pageHeader("Projects", {
      sub: "Progress, milestones and budget for each project. Tasks, risks and expenses are kept in Records.",
      actions: html`<a class="btn btn-quiet" href="#/c/${enc(c.id)}/records?kind=project"
        >Project records</a
      >`,
    })}
    ${list.length
      ? table({
          caption: "Projects",
          rows,
          columns: [
            {
              label: "Project",
              rowHeader: true,
              render: (r) =>
                html`<a href="#/c/${enc(c.id)}/records/${enc(r.p.id)}">${recName(r.p)}</a>`,
            },
            { label: "Status", render: (r) => statusBadge(r.p.status) },
            {
              label: "Tasks done",
              num: true,
              render: (r) => (r.s ? `${r.s.tasks_done} of ${r.s.tasks_total}` : ""),
            },
            {
              label: "Budget",
              num: true,
              render: (r) => (r.s ? amount(r.s.budget_minor, c.currency) : ""),
            },
            {
              label: "Spent",
              num: true,
              render: (r) => (r.s ? amount(r.s.spent_minor, c.currency) : ""),
            },
            {
              label: "Health",
              render: (r) => html`<span class="badge badge-${r.h.tone}">${r.h.text}</span>`,
            },
            {
              label: "Detail",
              render: (r) =>
                html`<a href="#/c/${enc(c.id)}/projects?project=${enc(r.p.id)}">Show</a>`,
            },
          ],
        })
      : empty(
          "No projects yet",
          "Create one in Records (kind: project), then add tasks, milestones and expenses.",
          html`<a class="btn" href="#/c/${enc(c.id)}/records/new?kind=project"
            >Create a project</a
          >`,
        )}
    ${pick
      ? html`<section class="panel" aria-labelledby="h-pd">
          <h2 id="h-pd">${recName(pick.p)}</h2>
          ${pick.s
            ? renderData(pick.s, c.currency)
            : html`<p class="hint">Status is not available to you.</p>`}
        </section>`
      : ""}
    ${list.length
      ? panelForm({
          id: "f-prep",
          title: "Produce a status report",
          fields: rep,
          currency: c.currency,
          submitText: "Produce report",
          open: !!pick,
          hint: "Shows progress, milestones, budget against spend and open high risks as of the date you choose.",
        })
      : ""}
    ${resultBox("prep-result")}`,
    mount(root) {
      if (!list.length) return;
      mountForm(root, "#f-prep", rep, c.currency, async (b) => {
        const r = await api.post(`${Pc}/projects/${enc(b.project)}/status-reports`, {
          as_of: b.as_of,
          persist: b.persist === true,
        });
        showIn(
          root,
          "prep-result",
          html`<section class="panel">
            <h2>Status report</h2>
            ${r?.report_id
              ? notice("success", "The report is filed in the company records.")
              : ""}${renderData(r, c.currency)}
          </section>`,
        );
      });
    },
  };
}

// ============================================================================================ FE-ADM-01 / FE-ADM-04: cohorts
export async function cohorts(ctx) {
  const { api, me } = ctx;
  guard(me, "programme.manage", "user.manage");
  const [cos, progs, studs] = await Promise.all([
    api.listAll("/cohorts").catch(() => []),
    api.listAll("/programmes").catch(() => []),
    api.listAll("/students", {}, 2000).catch(() => []),
  ]);
  const pn = new Map(progs.map((p) => [p.id, p.name || p.title || p.code]));
  const mk = [
    {
      name: "programme_id",
      label: "Programme",
      type: "select",
      required: true,
      options: progs.map((p) => ({ value: p.id, label: p.name || p.title || p.code })),
    },
    { name: "name", label: "Cohort name", type: "text", required: true },
  ];
  const add = [
    {
      name: "cohort_id",
      label: "Cohort",
      type: "select",
      required: true,
      options: cos.map((x) => ({ value: x.id, label: x.name })),
    },
    {
      name: "user_id",
      label: "Student",
      type: "lookup",
      required: true,
      options: studs.map((s) => ({
        value: s.id || s.user_id,
        label: s.name || s.email || String(s.id).slice(0, 8),
      })),
    },
  ];
  return {
    title: "Cohorts",
    nav: "admin",
    body: html`${pageHeader("Cohorts", {
        sub: "Groups of students on a programme. Put students in a cohort so trainers see them in class analytics.",
        actions: html`<a class="btn btn-quiet" href="#/admin/roster">Student roster</a>
          <a class="btn btn-quiet" href="#/admin/users">Users</a>`,
      })}
      <section class="panel" aria-labelledby="h-co">
        <h2 id="h-co">Cohorts (${cos.length})</h2>
        ${table({
          caption: "Cohorts",
          rows: cos,
          emptyText: "No cohorts yet.",
          columns: [
            { label: "Cohort", rowHeader: true, key: "name" },
            { label: "Programme", render: (x) => pn.get(x.programme_id) || "" },
            { label: "Students", num: true, key: "members" },
            {
              label: "Class view",
              render: (x) =>
                html`<a href="#/analytics/cohorts/${enc(x.id)}">Workload and heatmap</a>`,
            },
          ],
        })}
      </section>
      ${progs.length
        ? panelForm({
            id: "f-cohort",
            title: "Create a cohort",
            fields: mk,
            currency: "KES",
            submitText: "Create cohort",
          })
        : notice("info", "Create a programme first.")}
      ${cos.length && studs.length
        ? panelForm({
            id: "f-member",
            title: "Put a student in a cohort",
            fields: add,
            currency: "KES",
            submitText: "Add student",
            hint: "A student can be in more than one cohort.",
          })
        : ""}`,
    mount(root) {
      if (progs.length)
        mountForm(root, "#f-cohort", mk, "KES", async (b) => {
          await api.post(`/programmes/${enc(b.programme_id)}/cohorts`, { name: b.name });
          toast("Cohort created.");
          ctx.refresh();
        });
      if (cos.length && studs.length)
        mountForm(root, "#f-member", add, "KES", async (b) => {
          await api.post(`/cohorts/${enc(b.cohort_id)}/members`, { user_id: b.user_id });
          toast("Student added.");
          ctx.refresh();
        });
    },
  };
}

// ============================================================================================ panels used by other pages
// FE-INT-02: link a unit to an LMS course, or remove the link. Returns { node, mount(root, ctx) }.
export async function lmsLinkPanel(api) {
  const progs = await api.listAll("/programmes").catch(() => []);
  const units = (
    await Promise.all(
      progs.map((p) => api.listAll(`/programmes/${enc(p.id)}/units`).catch(() => [])),
    )
  ).flat();
  const f = [
    {
      name: "unit_id",
      label: "Unit",
      type: "select",
      required: true,
      options: units.map((u) => ({
        value: u.id,
        label: `${u.code ? u.code + " " : ""}${u.title || u.name}`,
      })),
    },
    { name: "lms_course_id", label: "Course id in your LMS", type: "text", required: true },
    { name: "lms_name", label: "Course name (optional)", type: "text" },
  ];
  return {
    node: units.length
      ? panelForm({
          id: "f-lmslink",
          title: "Link a unit to an LMS course",
          fields: f,
          currency: "KES",
          submitText: "Save link",
          hint: "Linking again replaces the earlier link for that unit.",
        })
      : "",
    mount(root, ctx) {
      if (units.length)
        mountForm(root, "#f-lmslink", f, "KES", async (b) => {
          await api.put(`/lms/units/${enc(b.unit_id)}/link`, {
            lms_course_id: b.lms_course_id,
            ...(b.lms_name ? { lms_name: b.lms_name } : {}),
          });
          toast("Link saved.");
          ctx.refresh();
        });
      wireActions(
        root,
        {
          unlink: async (d) => {
            if (
              !(await confirmAction(
                `Remove the LMS link for ${d.code}? The gradebook file for it will stop being available.`,
                { confirmText: "Remove link" },
              ))
            )
              return false;
            await api.del(`/lms/units/${enc(d.unit)}/link`);
            return "Link removed.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}
export const unlinkButton = (l) =>
  btn("Remove link", "unlink", { unit: l.unit_id, code: l.unit_code }, "btn btn-quiet");

// FE-INT-01: issue and revoke credentials, and resend decisions made before a student or unit was mapped.
const DIRS = [
  { value: "PORTAL_TO_VBL", label: "Portal to Lab (the Lab checks portal events with it)" },
  { value: "VBL_TO_PORTAL", label: "Lab to portal (the portal checks Lab events with it)" },
];
export function credentialPanel(api) {
  const f = [
    { name: "direction", label: "Direction", type: "select", required: true, options: DIRS },
    { name: "notes", label: "Note", type: "text" },
  ];
  const rs = [
    {
      name: "portal_student_id",
      label: "Portal student id (optional)",
      type: "text",
      hint: "Leave empty to resend for every student.",
    },
  ];
  return {
    node: html`${panelForm({
        id: "f-cred",
        title: "Issue a credential",
        fields: f,
        currency: "KES",
        submitText: "Issue credential",
        hint: "The secret is shown once. Copy it into the other system straight away.",
      })}
      <div id="cred-secret" aria-live="polite" tabindex="-1"></div>
      ${panelForm({
        id: "f-resync",
        title: "Resend earlier decisions",
        fields: rs,
        currency: "KES",
        submitText: "Resend decisions",
        hint: "Sends events for decisions made before the student or unit was linked to the portal.",
      })}`,
    mount(root, ctx) {
      mountForm(root, "#f-cred", f, "KES", async (b) => {
        const r = await api.post("/integration/v1/credentials", {
          direction: b.direction,
          ...(b.notes ? { notes: b.notes } : {}),
        });
        showIn(
          root,
          "cred-secret",
          notice(
            "success",
            html`Credential issued. Key: <code>${r.key_id}</code> Secret:
              <code>${r.secret}</code> This secret will not be shown again.`,
          ),
        );
        toast("Credential issued.");
      });
      mountForm(root, "#f-resync", rs, "KES", async (b) => {
        const r = await api.request("POST", "/integration/v1/resync/decisions", {
          body: {},
          query: b.portal_student_id ? { portal_student_id: b.portal_student_id } : {},
        });
        toast(`${r?.sent ?? 0} decision event(s) queued.`);
        ctx.refresh();
      });
      wireActions(
        root,
        {
          revoke: async (d) => {
            if (
              !(await confirmAction(
                `Revoke credential ${d.key}? Events signed with it will be refused.`,
                { confirmText: "Revoke" },
              ))
            )
              return false;
            await api.post(`/integration/v1/credentials/${enc(d.id)}/revoke`, {});
            return "Credential revoked.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}
export const revokeButton = (c) =>
  c.status === "ACTIVE"
    ? btn("Revoke", "revoke", { id: c.id, key: c.key_id }, "btn btn-quiet")
    : "";

// FE-AI-04: proposals the assistants made. Accepting records the decision only; the person then does the work through the normal screens.
export function proposalsPanel(rows) {
  return html`<section class="panel" aria-labelledby="h-prop">
    <h2 id="h-prop">Assistant proposals (${rows.length})</h2>
    <p class="hint">
      Suggestions an assistant made. Accepting only records your decision. Nothing happens until you
      carry it out yourself on the usual screen.
    </p>
    ${table({
      caption: "Assistant proposals",
      rows,
      emptyText: "No proposals are waiting.",
      columns: [
        { label: "Proposed", rowHeader: true, render: (p) => dateTime(p.created_at) },
        { label: "Action", render: (p) => label(p.action || "") },
        {
          label: "Detail",
          render: (p) =>
            html`<code
              >${typeof p.payload === "string" ? p.payload : JSON.stringify(p.payload || {})}</code
            >`,
        },
        {
          label: "Decision",
          render: (p) =>
            html`${btn("Accept", "prop-yes", { id: p.id })}
            ${btn("Decline", "prop-no", { id: p.id }, "btn btn-quiet")}`,
        },
      ],
    })}
  </section>`;
}
export function mountProposals(root, api, ctx) {
  wireActions(
    root,
    {
      "prop-yes": async (d) => {
        await api.post(`/ai/proposals/${enc(d.id)}/decision`, { accept: true });
        return "Accepted. Carry it out on the usual screen.";
      },
      "prop-no": async (d) => {
        await api.post(`/ai/proposals/${enc(d.id)}/decision`, { accept: false });
        return "Declined.";
      },
    },
    { onDone: () => ctx.refresh() },
  );
}

// FE-DASH-01: a student's open runs, soonest deadline first, clashes flagged.
export async function workloadPanel(api, me) {
  const rows = workloadRows(asItems(await api.get(`/students/${enc(me.user_id)}/workload`)));
  return html`<section class="panel" aria-labelledby="h-wl">
    <h2 id="h-wl">My open scenario runs</h2>
    ${table({
      caption: "Open scenario runs",
      rows,
      emptyText: "No scenario run is open.",
      columns: [
        {
          label: "Scenario",
          rowHeader: true,
          render: (r) =>
            html`<a href="#/runs/${enc(r.run)}"
              >${r.template ? String(r.template).slice(0, 8) : "Open run"}</a
            >`,
        },
        { label: "Deadline", render: (r) => (r.deadline ? date(r.deadline) : "none") },
        {
          label: "Note",
          render: (r) =>
            r.clash
              ? html`<span class="badge badge-warn">Another deadline the same day</span>`
              : "",
        },
      ],
    })}
  </section>`;
}

// FE-ACC-04: one custom period (the monthly button only makes twelve).
export function periodPanel() {
  const f = [
    { name: "name", label: "Period name", type: "text", required: true },
    { name: "start_date", label: "Starts", type: "date", required: true },
    { name: "end_date", label: "Ends", type: "date", required: true },
  ];
  return {
    node: panelForm({
      id: "f-period",
      title: "Create one period",
      fields: f,
      currency: "KES",
      submitText: "Create period",
      hint: "For a short year or an adjustment period. Periods cannot overlap.",
    }),
    mount(root, api, base, ctx) {
      mountForm(root, "#f-period", f, "KES", async (b) => {
        await api.post(`${base}/periods`, b);
        toast("Period created.");
        ctx.refresh();
      });
    },
  };
}
