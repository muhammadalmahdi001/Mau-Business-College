// Batch 44: partial frontend rows finished over routes that already existed. Every rule stays on the server; these screens ask and show.
//   /scenarios/editor       FE-SCN-06   analyse a definition, draft/version/publish/retire library entries, move institution templates through review
//   /c/:cid/org             FE-CO-04    organisation chart: departments, positions and who reports to whom, with forms to add
//   /c/:cid/history         FE-CO-05    history of profile edits (before and after) from the audit trail
//   /c/:cid/stock-checks    FE-INV-05   stock against the ledger, opening stock capitalised, link to counts
//   /c/:cid/tax-check       FE-BUD-02   every tax code reconciled to its control account
//   /c/:cid/import          FE-ADM-10   (replaces the batch 34 screen) map the file's columns to the Lab's before checking
//   /admin/curriculum       FE-ADM-03   rename programmes and units
//   /c/:cid/errors/:eid     FE-ACC-ERR  resolve one accounting error: suggested correcting entry, post it, or write it off (approver)
//   panels used by other pages: queueAgeingPanel (FE-DASH-04), aiStopPanel (FE-AI-04)
import { html, raw, esc } from "./html.js";
import {
  pageHeader,
  table,
  notice,
  stat,
  statusBadge,
  amount,
  empty,
  can,
  field,
  badge,
} from "./components.js";
import { toast, confirmAction, onSubmit } from "./dom.js";
import { label, date, dateTime, today, isIsoDate } from "./format.js";
import { panelForm, mountForm, wireActions } from "./forms.js";
import { renderData } from "./view-batch41.js";
import { previewHtml, templateList } from "./view-admin.js";
import { companyHref } from "./layout.js";
import { orgEditPanel, wireOrgEdit } from "./view-batch46.js";
import {
  suggestFields,
  parseCorrectionLines,
  correctionLinesToText,
  hasSingleEntry,
  buildOrg,
  countOrg,
  diffProfile,
  ageBuckets,
  csvHeader,
  guessMapping,
  mappingBody,
  missingRequired,
  STARTER_DEFINITION,
  definitionFromText,
  nextSteps,
  analysisSummary,
  isStopped,
} from "./helpers44.js";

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
const resultBox = (id) =>
  html`<div id="${id}" class="result" aria-live="polite" tabindex="-1"></div>`;
const showIn = (root, id, node) => {
  const el = root.querySelector("#" + id);
  if (el) {
    el.innerHTML = html`${node}`.toString();
    el.focus?.();
  }
};
const MAX_CSV = 600 * 1024;

// ============================================================================================ FE-SCN-06: scenario editor
export async function scenarioEditor(ctx) {
  const { api, me } = ctx;
  if (
    !["institution_admin", "trainer", "assessor"].includes(me.role) &&
    !can(me, "scenario.library.manage")
  )
    guard(me, "scenario.library.manage"); // staff author scenarios; the shared library is for platform administrators
  const [lib, tpls] = await Promise.all([
    api
      .get("/platform/scenarios", { limit: 200 })
      .then(asItems)
      .catch(() => null), // null = not a platform administrator
    api
      .get("/scenarios/templates", { limit: 200 })
      .then(asItems)
      .catch(() => []),
  ]);
  const tplName = (t) => t.title || t.data?.title || t.name || String(t.id).slice(0, 8);
  const libRow = (e) =>
    html`<tr>
      <th scope="row">${e.key}</th>
      <td class="num">${e.version_no}</td>
      <td>${e.title}</td>
      <td>${statusBadge(e.status)}</td>
      <td class="num">${e.imports ?? 0}</td>
      <td class="row-actions">
        ${btn("Load into editor", "lib-load", { key: e.key, v: e.version_no }, "btn btn-quiet")}
        ${e.status === "DRAFT"
          ? btn("Publish", "lib-publish", { key: e.key, v: e.version_no })
          : ""}
        ${e.status === "PUBLISHED"
          ? html`${btn("New version", "lib-new", { key: e.key })}
            ${btn("Retire", "lib-retire", { key: e.key, v: e.version_no }, "btn btn-quiet")}`
          : ""}
      </td>
    </tr>`;
  const libFields = [
    {
      name: "key",
      label: "Key",
      type: "text",
      required: true,
      hint: "Capital letters, digits and hyphens, for example TAX-VAT-AUDIT.",
    },
    { name: "title", label: "Title", type: "text", required: true },
    { name: "description", label: "Description", type: "textarea", required: true },
    {
      name: "domain",
      label: "Domain",
      type: "text",
      required: true,
      hint: "For example AUDIT, HR, TAX, SALES.",
    },
    {
      name: "difficulty",
      label: "Difficulty",
      type: "select",
      required: true,
      options: ["EASY", "MEDIUM", "HARD"].map((v) => ({ value: v, label: label(v) })),
    },
  ];
  return {
    title: "Scenario editor",
    nav: "scenarios",
    body: html`${pageHeader("Scenario editor", {
        sub: "Write a scenario as a definition, analyse it before anyone plays it, then move it through review. Nothing is published without the server's own checks.",
        actions: html`<a class="btn btn-quiet" href="#/scenarios/library">Scenario library</a>`,
      })}
      <section class="panel" aria-labelledby="h-def">
        <h2 id="h-def">Definition</h2>
        <form id="f-an" class="stack" novalidate>
          <div class="field">
            <label for="an-def">Scenario definition (JSON)</label
            ><textarea
              id="an-def"
              name="definition"
              class="code"
              rows="18"
              spellcheck="false"
              aria-describedby="an-hint"
            >
${JSON.stringify(STARTER_DEFINITION, null, 2)}</textarea
            >
            <p class="hint" id="an-hint">
              Stages have an id, a title, a narrative and choices (text, score, the stage to go to,
              and effects on variables). A stage with "end": true finishes the run.
            </p>
          </div>
          ${field({
            id: "an-seed",
            name: "seed",
            label: "Preview with a seed (optional)",
            type: "number",
            attrs: ' inputmode="numeric" min="0"',
            hint: "The same seed gives the same drawn variables and first events a student would get.",
          })}
          <div class="actions">
            <button class="btn btn-primary" type="submit">Analyse</button> ${btn(
              "Start from the example",
              "starter",
              {},
              "btn btn-quiet",
            )}
          </div>
        </form>
        ${resultBox("an-result")}
      </section>
      ${lib
        ? html`<section class="panel" aria-labelledby="h-lib">
              <h2 id="h-lib">Shared library (${lib.length})</h2>
              ${lib.length
                ? html`<div
                    class="table-wrap"
                    role="region"
                    aria-label="Library entries"
                    tabindex="0"
                  >
                    <table>
                      <caption class="sr-only">
                        Library entries
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Key</th>
                          <th scope="col" class="num">Version</th>
                          <th scope="col">Title</th>
                          <th scope="col">Status</th>
                          <th scope="col" class="num">Imports</th>
                          <th scope="col">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${lib.map(libRow)}
                      </tbody>
                    </table>
                  </div>`
                : html`<p class="hint">No entries yet.</p>`}
              <div class="actions">${btn("Load the standard scenarios", "lib-std")}</div>
            </section>
            ${panelForm({
              id: "f-new",
              title: "Save the definition above as a new draft entry",
              fields: libFields,
              currency: "KES",
              submitText: "Save draft",
              hint: "Uses the definition in the box above. A draft is invisible to institutions until it is published.",
            })}`
        : ""}
      <section class="panel" aria-labelledby="h-tp">
        <h2 id="h-tp">This institution's scenarios (${tpls.length})</h2>
        ${table({
          caption: "Scenario templates",
          rows: tpls,
          emptyText:
            "No scenario templates yet. An institution administrator can import one from the library.",
          columns: [
            { label: "Scenario", rowHeader: true, render: tplName },
            { label: "Status", render: (t) => statusBadge(t.status) },
            {
              label: "Move it on",
              render: (t) =>
                html`${nextSteps(t.status).map(
                  ([to, text]) =>
                    html`${btn(text, "tpl-go", { id: t.id, to, name: tplName(t) }, "btn btn-quiet")} `,
                )}`,
            },
          ],
        })}
        <p class="hint">
          A scenario is published by a second person, never by the one who wrote it. If the server
          refuses, it says why.
        </p>
      </section>
      ${resultBox("ed-result")}`,
    mount(root) {
      const ta = () => root.querySelector("#an-def");
      const say = (kind, text) => showIn(root, "ed-result", notice(kind, text));
      onSubmit(root, "#f-an", async (d) => {
        const body = { definition: definitionFromText(d.definition) };
        if (String(d.seed || "").trim() !== "") {
          if (!/^\d+$/.test(d.seed.trim())) throw new Error("Seed: enter a whole number.");
          body.seed = Number(d.seed);
        }
        const res = await api.post("/scenarios/authoring/analyse", body),
          a = res.analysis || res,
          preview = res.preview || a.preview;
        const probs = a.problems || [],
          warns = a.warnings || [],
          sum = analysisSummary(a);
        showIn(
          root,
          "an-result",
          html`${probs.length
            ? notice(
                "error",
                html`Fix these before it can be published:
                  <ul>
                    ${probs.map((p) => html`<li>${p}</li>`)}
                  </ul>`,
              )
            : notice("success", "No blocking problems.")}
          ${warns.length
            ? notice(
                "info",
                html`Advice:
                  <ul>
                    ${warns.map((w) => html`<li>${w}</li>`)}
                  </ul>`,
              )
            : ""}
          ${sum.length ? html`<dl class="stats">${sum.map(([k, v]) => stat(k, v))}</dl>` : ""}
          ${preview
            ? html`<h3>Preview for seed ${body.seed}</h3>
                ${renderData(preview)}`
            : ""}`,
        );
      });
      mountForm(root, "#f-new", libFields, "KES", async (b) => {
        await api.post("/platform/scenarios", { ...b, definition: definitionFromText(ta().value) });
        toast("Draft saved.");
        ctx.refresh();
      });
      wireActions(
        root,
        {
          starter: () => {
            ta().value = JSON.stringify(STARTER_DEFINITION, null, 2);
            toast("Example loaded.");
            return false;
          }, // false: nothing changed on the server, so the page must not refresh and wipe what was just loaded
          "lib-load": async (d) => {
            const e = await api.get(`/scenarios/library/${enc(d.key)}`, { version: d.v });
            ta().value = JSON.stringify(e.definition || {}, null, 2);
            toast(`Loaded ${d.key} version ${d.v}.`);
            return false;
          },
          "lib-publish": async (d) => {
            if (
              !(await confirmAction(
                `Publish ${d.key} version ${d.v}? Institutions will be able to import it.`,
                { confirmText: "Publish", danger: false },
              ))
            )
              return false;
            await api.post(`/platform/scenarios/${enc(d.key)}/${enc(d.v)}/publish`, {});
            return "Published.";
          },
          "lib-new": async (d) => {
            await api.post(`/platform/scenarios/${enc(d.key)}/new-version`, {});
            return "A new draft version was started.";
          },
          "lib-retire": async (d) => {
            if (
              !(await confirmAction(
                `Retire ${d.key} version ${d.v}? It stays visible to institutions that already imported it.`,
                { confirmText: "Retire" },
              ))
            )
              return false;
            await api.post(`/platform/scenarios/${enc(d.key)}/${enc(d.v)}/retire`, {
              reason: "Retired from the scenario editor",
            });
            return "Retired.";
          },
          "lib-std": async () => {
            const r = await api.post("/platform/scenarios/install-standard", {});
            const n = (Array.isArray(r) ? r : r?.added || []).length;
            return n
              ? `${n} standard scenario(s) loaded.`
              : "The standard scenarios were already loaded.";
          },
          "tpl-go": async (d) => {
            if (
              !(await confirmAction(`Move "${d.name}" to ${label(d.to)}?`, {
                confirmText: "Yes, move it",
                danger: d.to === "RETIRED",
              }))
            )
              return false;
            await api.post(`/scenarios/templates/${enc(d.id)}/transition`, { to: d.to });
            return `Moved to ${label(d.to)}.`;
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}

// ============================================================================================ FE-CO-04: organisation chart
function orgDept(d, depth = 0) {
  const pos = (p) =>
    html`<li>
      <span class="org-node">${p.title}</span>${p.children?.length
        ? html`<ul>
            ${p.children.map(pos)}
          </ul>`
        : ""}
    </li>`;
  return html`<li>
    <span class="org-node dept">${d.name}</span>
    <span class="muted"
      >${(d.positions || []).length} position${(d.positions || []).length === 1 ? "" : "s"}</span
    >
    ${d.tree.length
      ? html`<ul aria-label="Positions in ${d.name}">
          ${d.tree.map(pos)}
        </ul>`
      : ""}${d.children.length
      ? html`<ul aria-label="Departments under ${d.name}">
          ${d.children.map((x) => orgDept(x, depth + 1))}
        </ul>`
      : ""}
  </li>`;
}
export async function orgChart(ctx) {
  const { api, company: c } = ctx,
    Pc = PC(c);
  const structure = await api.get(`${Pc}/org-structure`).then(asItems);
  const roots = buildOrg(structure),
    n = countOrg(roots);
  const deptOpts = structure.map((d) => ({ value: d.id, label: d.name }));
  const posOpts = structure.flatMap((d) =>
    (d.positions || []).map((p) => ({ value: p.id, label: `${p.title} (${d.name})` })),
  );
  const deptF = [
    { name: "name", label: "Department name", type: "text", required: true },
    { name: "parent_id", label: "Part of (optional)", type: "select", options: deptOpts },
  ];
  const posF = [
    {
      name: "department_id",
      label: "Department",
      type: "select",
      required: true,
      options: deptOpts,
    },
    { name: "title", label: "Position title", type: "text", required: true },
    { name: "reports_to", label: "Reports to (optional)", type: "select", options: posOpts },
  ];
  return {
    title: "Organisation chart",
    company: c,
    tab: "org",
    body: html`${pageHeader("Organisation chart", {
      sub: "Departments and the positions in them, with who reports to whom.",
      actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/structure")}"
        >Branches and cost centres</a
      >`,
    })}
    ${roots.length
      ? html`<section class="panel" aria-labelledby="h-org">
          <h2 id="h-org">
            ${n.departments} department${n.departments === 1 ? "" : "s"}, ${n.positions}
            position${n.positions === 1 ? "" : "s"}
          </h2>
          <ul class="org-tree">
            ${roots.map((d) => orgDept(d))}
          </ul>
        </section>`
      : empty("No departments yet", "Add the first department below, then the positions in it.")}
    ${panelForm({
      id: "f-dept",
      title: "Add a department",
      fields: deptF,
      currency: c.currency,
      submitText: "Add department",
      open: !roots.length,
    })}
    ${structure.length
      ? panelForm({
          id: "f-pos",
          title: "Add a position",
          fields: posF,
          currency: c.currency,
          submitText: "Add position",
          hint: "A position can report to another position; choose it to draw the reporting line.",
        })
      : ""}
    ${orgEditPanel(structure)}`,
    mount(root) {
      wireOrgEdit(root, api, ctx, structure); // FE-CO-04: edit and delete
      mountForm(root, "#f-dept", deptF, c.currency, async (b) => {
        await api.post(`${Pc}/departments`, b);
        toast("Department added.");
        ctx.refresh();
      });
      if (structure.length)
        mountForm(root, "#f-pos", posF, c.currency, async (b) => {
          await api.post(`${Pc}/positions`, b);
          toast("Position added.");
          ctx.refresh();
        });
    },
  };
}

// ============================================================================================ FE-CO-05: profile history
export async function profileHistory(ctx) {
  const { api, me, company: c } = ctx;
  const allowed = can(me, "audit.read");
  const ev = allowed
    ? await api
        .get("/audit/events", { entity: "company", entity_id: c.id, limit: 100 })
        .then(asItems)
        .catch(() => [])
    : [];
  const rows = ev.map((e) => ({
    e,
    changes: e.action === "company.update" ? diffProfile(e.detail) : [],
  }));
  return {
    title: "Profile history",
    company: c,
    tab: "history",
    body: html`${pageHeader("Profile history", {
      sub: "Every change to this company's profile, objectives and policies, with what it was before.",
      actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/edit")}"
        >Edit the profile</a
      >`,
    })}
    ${!allowed
      ? notice(
          "info",
          "The history comes from the audit trail, which your role cannot read. Ask your trainer or administrator.",
        )
      : ""}
    ${allowed
      ? table({
          caption: "Changes to the company",
          rows,
          emptyText: "Nothing has changed since the company was created.",
          columns: [
            { label: "When", rowHeader: true, render: ({ e }) => dateTime(e.at || e.created_at) },
            {
              label: "What happened",
              render: ({ e }) => label(String(e.action || "").replace("company.", "")),
            },
            {
              label: "By",
              render: ({ e }) => (e.actor_id ? String(e.actor_id).slice(0, 8) : "system"),
            },
            {
              label: "Changed",
              render: ({ changes }) =>
                changes.length
                  ? html`<ul class="plain">
                      ${changes.map(
                        (x) =>
                          html`<li>
                            <strong>${x.label}</strong>: <del>${x.from}</del> &rarr;
                            <ins>${x.to}</ins>
                          </li>`,
                      )}
                    </ul>`
                  : html`<span class="muted">&ndash;</span>`,
            },
          ],
        })
      : ""}`,
  };
}

// ============================================================================================ FE-INV-05: stock against the ledger
export async function stockChecks(ctx) {
  const { api, company: c } = ctx,
    Pc = PC(c);
  const [integ, val, low] = await Promise.all([
    api.get(`${Pc}/inventory/integrity`).catch((e) => ({ error: e })),
    api.get(`${Pc}/inventory/valuation`).catch(() => null),
    api
      .get(`${Pc}/inventory/reorder`)
      .then(asItems)
      .catch(() => []),
  ]);
  const issues = integ.issues || [],
    hasWarn = issues.some((i) => i.severity === "warning");
  const openF = [
    {
      name: "date",
      label: "Opening stock date",
      type: "date",
      required: true,
      value: "today",
      hint: "Posts one journal that brings the stock the products already hold into the ledger. It can only be done once for stock that has no movement yet.",
    },
  ];
  return {
    title: "Stock checks",
    company: c,
    tab: "stock-checks",
    body: html`${pageHeader("Stock checks", {
        sub: "Does the stock the products hold agree with what the ledger says? Counting, damage and write-down are recorded from each product.",
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/inventory")}"
          >Back to inventory</a
        >`,
      })}
      ${integ.error
        ? notice("error", integ.error.detail || "The check could not be run.")
        : notice(
            integ.ok ? (hasWarn ? "info" : "success") : "error",
            integ.ok
              ? hasWarn
                ? "No errors, but some stock is not in the ledger yet."
                : "Stock and ledger agree."
              : "Stock and ledger disagree. Do not rely on the figures until this is understood.",
          )}
      ${val
        ? html`<dl class="stats">
            ${stat("Stock value", amount(val.total_value_minor, c.currency))}${stat(
              "Inventory in the ledger",
              val.ledger_balance_minor === null || val.ledger_balance_minor === undefined
                ? "no account"
                : amount(val.ledger_balance_minor, c.currency),
            )}${stat("Items at or below reorder level", low.length)}
          </dl>`
        : ""}
      ${table({
        caption: "What the check found",
        rows: issues,
        emptyText: integ.error ? "" : "Nothing to report.",
        columns: [
          {
            label: "Kind",
            rowHeader: true,
            render: (i) => badge(i.severity === "error" ? "FAILED" : "PENDING"),
          },
          { label: "Code", render: (i) => label(i.code) },
          { label: "Detail", key: "detail" },
        ],
      })}
      ${hasWarn
        ? panelForm({
            id: "f-open",
            title: "Bring opening stock into the ledger",
            fields: openF,
            currency: c.currency,
            submitText: "Post opening stock",
            open: true,
          })
        : ""}
      <section class="panel" aria-labelledby="h-low">
        <h2 id="h-low">At or below reorder level (${low.length})</h2>
        ${table({
          caption: "Reorder list",
          rows: low,
          emptyText: "Nothing needs reordering.",
          columns: [
            { label: "Product", rowHeader: true, render: (p) => p.name || p.sku },
            { label: "On hand", num: true, render: (p) => p.stock_qty },
            { label: "Reorder level", num: true, render: (p) => p.reorder_level },
          ],
        })}
        <p><a href="${companyHref(c.id, "/inventory/reorder")}">Open the full reorder page</a></p>
      </section>`,
    mount(root) {
      if (hasWarn)
        mountForm(root, "#f-open", openF, c.currency, async (b) => {
          await api.post(`${Pc}/inventory/opening-stock`, b);
          toast("Opening stock posted.");
          ctx.refresh();
        });
    },
  };
}

// ============================================================================================ FE-BUD-02: tax codes reconciled to the control account
export async function taxCheck(ctx) {
  const { api, company: c } = ctx,
    Pc = PC(c);
  const codes = await api.get(`${Pc}/tax/codes`).then(asItems);
  const recs = await Promise.all(
    codes.map((t) =>
      api
        .get(`${Pc}/tax/codes/${enc(t.code)}/reconcile`)
        .then((r) => ({ t, r }))
        .catch((e) => ({ t, err: e })),
    ),
  );
  const bad = recs.filter((x) => x.r && !x.r.reconciled).length;
  return {
    title: "Tax reconciliation",
    company: c,
    tab: "tax-check",
    body: html`${pageHeader("Tax reconciliation", {
      sub: "Each tax code's transactions and adjustments must equal the balance of its control account. A difference means something was posted to the account directly.",
      actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/tax")}">Back to tax</a>`,
    })}
    ${!codes.length
      ? empty("No tax codes yet", "Add a tax code on the Tax page first.")
      : notice(
          bad ? "error" : "success",
          bad
            ? `${bad} code${bad === 1 ? "" : "s"} do not reconcile.`
            : "Every tax code reconciles to its control account.",
        )}
    ${codes.length
      ? table({
          caption: "Tax codes against their control accounts",
          rows: recs,
          columns: [
            {
              label: "Tax code",
              rowHeader: true,
              render: ({ t }) => `${t.code}${t.name ? " " + t.name : ""}`,
            },
            { label: "Control account", render: ({ r }) => r?.control_account || "" },
            {
              label: "Ledger",
              num: true,
              render: ({ r }) => (r ? amount(r.ledger_minor, c.currency) : ""),
            },
            {
              label: "Transactions",
              num: true,
              render: ({ r }) => (r ? amount(r.computed_minor, c.currency) : ""),
            },
            {
              label: "Difference",
              num: true,
              render: ({ r }) =>
                r ? amount(r.ledger_minor - r.computed_minor, c.currency, { blankZero: true }) : "",
            },
            {
              label: "Result",
              render: ({ r, err }) =>
                err
                  ? html`<span class="muted">${err.detail || "could not check"}</span>`
                  : statusBadge(r.reconciled ? "DONE" : "FAILED"),
            },
          ],
        })
      : ""}`,
  };
}

// ============================================================================================ FE-ADM-10: import with column mapping
export async function importMapped(ctx) {
  const { api, company: c } = ctx;
  const [tpl, jobs] = await Promise.all([
    api.get("/import/templates"),
    api.get(`/import/${enc(c.id)}/jobs`, { limit: 10 }).catch(() => ({ items: [] })),
  ]);
  const list = templateList(tpl),
    by = Object.fromEntries(list.map((t) => [t.target, t]));
  return {
    title: "Import records",
    company: c,
    tab: "import",
    nav: "companies",
    body: html`${pageHeader("Import records", {
        sub: "Choose the file, say which of its columns is which, check it, and only then import. Nothing is added until you confirm.",
      })}
      <form id="imp" class="stack" novalidate>
        ${field({
          id: "target",
          label: "What are you importing?",
          required: true,
          options: list.map((t) => ({ value: t.target, label: label(t.target) })),
        })}
        <div class="field">
          <label for="imp-file">CSV file (optional)</label
          ><input id="imp-file" name="file" type="file" accept=".csv,text/csv" />
          <p class="hint">Or paste the rows below. The first line must be the column names.</p>
        </div>
        ${field({
          id: "csv",
          label: "CSV text",
          type: "textarea",
          hint: "Amounts in columns ending _minor are whole numbers in minor units (for KES, cents).",
        })}
        <div class="actions">
          <button class="btn" type="submit" id="imp-next">Match the columns</button>
        </div>
      </form>
      <div id="imp-map" aria-live="polite"></div>
      <div id="imp-result" aria-live="polite"></div>
      <section class="panel" aria-labelledby="h-jobs">
        <h2 id="h-jobs">Recent imports</h2>
        ${table({
          caption: "Recent imports",
          rows: jobs.items || [],
          emptyText: "No imports yet.",
          columns: [
            { label: "Import", rowHeader: true, render: (j) => label(j.target) },
            { label: "Status", render: (j) => statusBadge(j.status) },
            { label: "Rows", num: true, key: "total" },
            { label: "Valid", num: true, key: "valid" },
            { label: "Checked", render: (j) => dateTime(j.created_at) },
          ],
        })}
      </section>`,
    mount(root) {
      let text = "",
        target = "",
        headers = [];
      const mapBox = root.querySelector("#imp-map"),
        out = root.querySelector("#imp-result");
      onSubmit(root, "#imp", async (d, form) => {
        text = (d.csv || "").trim();
        target = d.target;
        const f = form.querySelector("#imp-file")?.files?.[0];
        if (f) {
          if (f.size > MAX_CSV)
            throw new Error("That file is too large. Split it into files under about 600 KB.");
          text = await f.text();
        }
        if (!text.trim()) throw new Error("Choose a file or paste the CSV rows first.");
        headers = csvHeader(text);
        if (!headers.length) throw new Error("The first line has no column names.");
        const spec = by[target],
          fields = spec.columns,
          guess = guessMapping(headers, fields);
        out.innerHTML = "";
        mapBox.innerHTML = html`<form
          id="imp-map-form"
          class="panel stack"
          aria-labelledby="h-map"
          novalidate
        >
          <h2 id="h-map" tabindex="-1">Match the columns</h2>
          <p class="hint">
            Left: what the Lab needs. Right: the column in your file. Columns marked required must
            be matched; leave the others empty to skip them.
          </p>
          ${fields.map(
            (f2, i) =>
              html`<div class="field">
                <label for="m-${i}"
                  >${f2}${spec.required.includes(f2)
                    ? html`<span class="req"> (required)</span>`
                    : ""}</label
                >
                <select id="m-${i}" name="${f2}">
                  <option value="">(not in my file)</option>
                  ${headers.map(
                    (h) =>
                      html`<option value="${h}" ${guess[f2] === h ? raw(" selected") : ""}>
                        ${h}
                      </option>`,
                  )}
                </select>
              </div>`,
          )}
          <div class="actions">
            <button class="btn btn-primary" type="submit">Check the file</button>
          </div>
        </form>`.toString();
        mapBox.querySelector("#h-map")?.focus();
        onSubmit(mapBox, "#imp-map-form", async (m) => {
          const miss = missingRequired(m, spec.required);
          if (miss.length)
            throw new Error("Match these required columns first: " + miss.join(", ") + ".");
          const res = await api.post(`/import/${enc(c.id)}/${enc(target)}/validate`, {
            csv: text,
            mapping: mappingBody(m, fields),
          });
          out.innerHTML = previewHtml(res).toString();
          out.querySelector("#h-prev")?.focus?.();
        });
      });
      out.addEventListener("click", async (ev) => {
        const b = ev.target.closest("[data-commit]");
        if (!b) return;
        const skip = b.dataset.skip === "1";
        if (
          skip &&
          !(await confirmAction(
            "Rows with problems will be left out. You will need to fix and import them separately.",
            { confirmText: "Import the good rows", danger: false },
          ))
        )
          return;
        b.disabled = true;
        try {
          const r = await api.post(`/import/jobs/${enc(b.dataset.commit)}/commit`, {
            skip_invalid: skip,
          });
          toast(`Imported ${r?.imported ?? ""} row(s).`.replace("  ", " "));
          ctx.nav(companyHref(c.id, "/import") + "?done=" + Date.now());
        } catch (e) {
          b.disabled = false;
          toast(e.detail || e.message, "error");
        }
      });
    },
  };
}

// ============================================================================================ FE-ADM-03: rename programmes and units
export async function curriculum(ctx) {
  const { api, me, query } = ctx;
  guard(me, "programme.manage");
  const progs = await api.get("/programmes", { limit: 200 }).then(asItems);
  const pid = query.programme && progs.some((p) => p.id === query.programme) ? query.programme : "";
  const units = pid
    ? await api
        .get(`/programmes/${enc(pid)}/units`, { limit: 200 })
        .then(asItems)
        .catch(() => [])
    : [];
  const progF = [
    {
      name: "programme_id",
      label: "Programme",
      type: "select",
      required: true,
      options: progs.map((p) => ({ value: p.id, label: p.name })),
      value: pid,
    },
    { name: "name", label: "New name", type: "text", required: true },
  ];
  const unitF = [
    {
      name: "unit_id",
      label: "Unit",
      type: "select",
      required: true,
      options: units.map((u) => ({ value: u.id, label: u.name })),
    },
    { name: "name", label: "New name", type: "text", required: true },
  ];
  return {
    title: "Rename programmes and units",
    nav: "admin-curriculum",
    body: html`${pageHeader("Rename programmes and units", {
        sub: "Names change everywhere they are shown. Competencies, rubrics and evidence keep their own history.",
        actions: html`<a class="btn btn-quiet" href="#/admin/programmes">Programmes and units</a>`,
      })}
      ${panelForm({
        id: "f-rp",
        title: "Rename a programme",
        fields: progF,
        currency: "KES",
        submitText: "Rename programme",
        open: true,
      })}
      <form class="inline-form" data-nav="/admin/curriculum" aria-label="Choose a programme">
        ${field({
          id: "cur-p",
          name: "programme",
          label: "Programme whose units to rename",
          options: [
            { value: "", label: "(choose)" },
            ...progs.map((p) => ({ value: p.id, label: p.name })),
          ],
          value: pid,
        })}<button class="btn" type="submit">Show units</button>
      </form>
      ${pid
        ? units.length
          ? panelForm({
              id: "f-ru",
              title: "Rename a unit",
              fields: unitF,
              currency: "KES",
              submitText: "Rename unit",
              open: true,
            })
          : html`<p class="hint">This programme has no units yet.</p>`
        : ""}`,
    mount(root) {
      mountForm(root, "#f-rp", progF, "KES", async (b) => {
        await api.put(`/programmes/${enc(b.programme_id)}`, { name: b.name });
        toast("Programme renamed.");
        ctx.refresh();
      });
      if (pid && units.length)
        mountForm(root, "#f-ru", unitF, "KES", async (b) => {
          await api.put(`/units/${enc(b.unit_id)}`, { name: b.name });
          toast("Unit renamed.");
          ctx.refresh();
        });
    },
  };
}

// ============================================================================================ panels used by other pages
// FE-DASH-04: how long submissions have waited. Text first (the numbers), the bar is only a picture of them.
export function queueAgeingPanel(items, nowMs = Date.now()) {
  const a = ageBuckets(items, nowMs),
    pct = (n) => (a.total ? Math.round((n / a.total) * 100) : 0);
  if (!a.total) return "";
  return html`<section class="panel" aria-labelledby="h-age">
    <h2 id="h-age">How long they have waited</h2>
    <div
      class="age-bar"
      role="img"
      aria-label="${a.bands.map((b) => `${b.count} ${b.text.toLowerCase()}`).join(", ")}"
    >
      ${a.bands.map((b) =>
        b.count ? html`<span class="age-${b.id}" style="flex: ${b.count}"></span>` : "",
      )}
    </div>
    <dl class="stats">
      ${a.bands.map((b) => stat(b.text, `${b.count} (${pct(b.count)}%)`))}${stat(
        "Oldest",
        a.oldestDays === null ? "" : `${a.oldestDays} day${a.oldestDays === 1 ? "" : "s"}`,
      )}
    </dl>
    ${a.overdue
      ? notice(
          "error",
          `${a.overdue} submission${a.overdue === 1 ? " has" : "s have"} waited more than a week.`,
        )
      : ""}
  </section>`;
}

// FE-AI-04: the stop switch. The server has no separate switch: a monthly limit of zero stops every assistant, so this sets and clears that limit.
export function aiStopPanel(budget) {
  const stopped = isStopped(budget);
  return html`<section class="panel" aria-labelledby="h-stop">
    <h2 id="h-stop">Stop the assistants</h2>
    ${stopped
      ? notice(
          "error",
          "The assistants are stopped: the monthly limit is zero, so no answer is produced.",
        )
      : html`<p class="hint">
          Sets the monthly limit to zero. Every assistant stops answering at once and held answers
          stay held. Turn them back on by setting a limit again.
        </p>`}
    <div class="actions">
      ${stopped
        ? btn("Turn the assistants back on", "ai-resume")
        : btn("Stop all assistants now", "ai-stop", {}, "btn btn-danger")}
    </div>
  </section>`;
}
export function wireAiStop(root, api, ctx, resumeCapMicro = 5_000_000) {
  wireActions(
    root,
    {
      "ai-stop": async () => {
        if (
          !(await confirmAction(
            "Stop every assistant now? Nobody will get an AI answer until you turn them back on.",
            { confirmText: "Stop all assistants" },
          ))
        )
          return false;
        await api.put("/ai/budget", { monthly_cap_micro: 0, alert_pct: 80 });
        return "The assistants are stopped.";
      },
      "ai-resume": async () => {
        await api.put("/ai/budget", { monthly_cap_micro: resumeCapMicro, alert_pct: 80 });
        return "The assistants are on again with a limit you can change below.";
      },
    },
    { onDone: () => ctx.refresh() },
  );
}

// ============================================================================================ resolve one accounting error
// The register (view-ops.js:errors) lists errors; the routes to suggest, post and write off a correction had no screen until now.
export async function errorDetail(ctx) {
  const { api, me, company: c, params } = ctx,
    Pc = PC(c);
  const [list, cat, accs] = await Promise.all([
    api.get(`${Pc}/errors`).then(asItems),
    api.get("/accounting-errors/catalogue"),
    api.listAll(`${Pc}/accounts`).catch(() => []),
  ]);
  const e = list.find((x) => x.id === params.eid);
  if (!e)
    throw Object.assign(new Error("not found"), {
      status: 404,
      detail: "That error is not in this company's register.",
    });
  const info = cat.find((k) => k.kind === e.kind) || {},
    isOpen = (e.status || "OPEN") === "OPEN",
    single = hasSingleEntry(e.kind),
    mayWriteOff = can(me, "accounting.manage");
  const accOpts = accs
    .filter((a) => a.active !== false)
    .map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }));
  const sugFields = suggestFields(e.kind).map((f) =>
    f.type === "account"
      ? { ...f, type: "lookup", required: true, options: accOpts }
      : f.type === "side"
        ? {
            ...f,
            type: "select",
            required: true,
            options: [
              { value: "DEBIT", label: "Debit" },
              { value: "CREDIT", label: "Credit" },
            ],
          }
        : { ...f, required: true },
  );
  const corF = [
    {
      name: "date",
      label: "Date of the correcting entry",
      type: "date",
      required: true,
      value: "today",
    },
    {
      name: "lines",
      label: "Lines of the correcting entry",
      type: "textarea",
      required: true,
      hint: "One per line: account code, D or C, amount. For example 5200, D, 1500.00. Debits must equal credits.",
    },
    { name: "reason", label: "Reason", type: "text", required: true },
  ];
  const offF = [
    { name: "reason", label: "Why it is not worth correcting", type: "text", required: true },
  ];
  const journalLink = e.correction_journal_id
    ? html`<a href="${companyHref(c.id, "/journals/" + enc(e.correction_journal_id))}"
        >Open the correcting entry</a
      >`
    : "";
  return {
    title: "Accounting error",
    company: c,
    tab: "errors",
    body: html`${pageHeader(info.name || label(e.kind), {
        sub: e.description,
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/errors")}"
          >All errors</a
        >`,
      })}
      <dl class="stats">
        ${stat("Amount", amount(e.amount_minor, c.currency))}${stat(
          "Found",
          date(e.discovered_on),
        )}${stat("Status", label(e.status || "OPEN"))}
      </dl>
      <section class="panel" aria-labelledby="h-what">
        <h2 id="h-what">What kind of error this is</h2>
        <p>${info.description || ""}</p>
        <p><strong>How it is corrected:</strong> ${info.correction || ""}</p>
        ${info.affects_trial_balance === false
          ? html`<p class="hint">
              This kind of error does not stop the trial balance from agreeing, so the trial balance
              will not show it.
            </p>`
          : ""}
      </section>
      ${!isOpen
        ? html`<section class="panel" aria-labelledby="h-done">
            <h2 id="h-done">How it was closed</h2>
            ${notice(
              e.status === "CORRECTED" ? "success" : "info",
              e.status === "CORRECTED"
                ? "A correcting entry was posted."
                : "It was written off as not worth correcting.",
            )}
            <p><strong>Reason:</strong> ${e.resolution || ""}</p>
            ${e.resolved_at ? html`<p class="muted">Closed ${dateTime(e.resolved_at)}.</p>` : ""}
            <p>${journalLink}</p>
          </section>`
        : html`${single
              ? panelForm({
                  id: "f-sug",
                  title: "Suggest the correcting entry",
                  fields: sugFields,
                  currency: c.currency,
                  submitText: "Suggest the entry",
                  open: true,
                  hint: "Nothing is posted. The suggestion fills the box below and you can change it before posting.",
                })
              : notice(
                  "info",
                  "This kind of error has no single correcting entry. Write the lines yourself below, or write it off if it is too small to matter.",
                )}
            <div id="sug-out" class="result" aria-live="polite" tabindex="-1"></div>
            ${panelForm({
              id: "f-cor",
              title: "Post the correcting entry",
              fields: corF,
              currency: c.currency,
              submitText: "Post the correction",
              open: true,
              hint: "This posts an adjusting journal and closes the error with it.",
            })}
            ${mayWriteOff
              ? panelForm({
                  id: "f-off",
                  title: "Write it off",
                  fields: offF,
                  currency: c.currency,
                  submitText: "Write it off",
                  hint: "For an error too small to be worth correcting. Needs the approver permission; the reason goes on the audit trail.",
                })
              : ""}`}`,
    mount(root) {
      if (!isOpen) return;
      const box = () => root.querySelector("#f-cor-lines");
      if (single)
        mountForm(root, "#f-sug", sugFields, c.currency, async (body) => {
          // body: accounts as codes, side as DEBIT/CREDIT, money as minor units
          const r = await api.post(`${Pc}/errors/${enc(e.id)}/suggestion`, body);
          if (box()) box().value = correctionLinesToText(r.lines, c.currency);
          showIn(
            root,
            "sug-out",
            notice(
              "success",
              html`Suggested entry loaded into the box below. ${r.explanation || ""}`,
            ),
          );
        });
      onSubmit(root, "#f-cor", async (d) => {
        if (!isIsoDate(d.date)) throw new Error("Enter the date of the correcting entry.");
        const lines = parseCorrectionLines(d.lines, c.currency);
        if (!String(d.reason || "").trim()) throw new Error("Enter a reason.");
        if (
          !(await confirmAction(
            "This posts a correcting journal to the ledger and closes the error. The journal can be reversed afterwards, not deleted.",
            { confirmText: "Post the correction", danger: false },
          ))
        )
          return;
        const r = await api.post(`${Pc}/errors/${enc(e.id)}/correct`, {
          date: d.date,
          lines,
          reason: d.reason.trim(),
        });
        toast("Correcting entry posted.");
        ctx.nav(companyHref(c.id, "/journals/" + enc(r.journal_id)));
      });
      if (mayWriteOff)
        onSubmit(root, "#f-off", async (d) => {
          if (!String(d.reason || "").trim()) throw new Error("Enter a reason.");
          if (
            !(await confirmAction(
              "Write this error off without correcting the books? The reason is kept on the audit trail.",
              { confirmText: "Write it off" },
            ))
          )
            return;
          await api.post(`${Pc}/errors/${enc(e.id)}/write-off`, { reason: d.reason.trim() });
          toast("Error written off.");
          ctx.refresh();
        });
    },
  };
}
