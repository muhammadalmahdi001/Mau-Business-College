// Batch 52: screens for the batch 52 routes (outside connections, payments, fines and ISBN, verified references, OneRoster, LTI,
// attendance import, rubric map, sign-in with the institution's provider).
//   /admin/connections                    set up, switch off or remove each outside connection; test the model; make the LTI key
//   /admin/oneroster                      pull students from the OneRoster service; run history
//   /admin/lti                            the Lab's key address, scores sent back to the LMS, send one
//   /c/:cid/payments                      ask a customer to pay an invoice from their phone; follow the request
//   /library/fines                        fine policy, fines (a student sees their own), mark paid or waive
//   /library/isbn                         look an ISBN up; fill the blank fields of a catalogue item
//   /admin/curriculum/references          verified official references for task mappings (a second person verifies)
//   /admin/curriculum/rubric-map          map a rubric's criteria onto the portal's numeric criteria
//   /videos/:vid/attendance-import        import a Zoom, Teams or Meet report, or read it from Zoom
//   /security/identities                  link or unlink the provider identity
//   /auth/callback                        the provider sends the person back here
import { html, raw, esc } from "./html.js";
import { pageHeader, table, notice, stat, badge, empty, can, field } from "./components.js";
import { toast, confirmAction, askText, onSubmit } from "./dom.js";
import { label, date, dateTime, money, today, toMinor, isIsoDate } from "./format.js";
import { wireActions } from "./forms.js";
import { renderData } from "./view-batch41.js";
import * as h from "./helpers52.js";

const enc = encodeURIComponent;
const asItems = (r) => (Array.isArray(r) ? r : r?.items || []);
const forbidden = () =>
  Object.assign(new Error("forbidden"), {
    status: 403,
    detail: "Your role cannot open this page.",
  });
const guard = (me, ...perms) => {
  if (!can(me, ...perms)) throw forbidden();
};
const STAFF = ["institution_admin", "trainer", "assessor"];
const staffOnly = (me) => {
  if (!STAFF.includes(me.role) && !can(me, "*")) throw forbidden();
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
const SR = (x) => html`<span class="sr-only"> ${x}</span>`;
const result = (id) => html`<div id="${id}" class="result" aria-live="polite" tabindex="-1"></div>`;
const show = (root, id, node) => {
  const el = root.querySelector("#" + id);
  if (el) {
    el.innerHTML = html`${node}`.toString();
    el.focus?.();
  }
};
const adminBack = html`<a class="btn btn-quiet" href="#/admin/system">System administration</a>`;
const check = (id, name, text, on) =>
  html`<div class="check">
    <input
      type="checkbox"
      id="${id}"
      name="${name}"
      value="yes"
      ${on ? raw(" checked") : ""}
    /><label for="${id}">${text}</label>
  </div>`;

// ================================================================================================================ connections
function connectorForm(kind, spec, row, view) {
  const cfg = view?.config || {},
    have = new Set(view?.secrets_set || []),
    id = (n) => `${kind}-${n}`;
  const control = (f) => {
    const v = cfg[f.name];
    if (f.type === "bool") return check(id(f.name), f.name, f.label, !!v);
    if (f.type === "select")
      return field({
        id: id(f.name),
        name: f.name,
        label: f.label,
        hint: f.hint,
        value: v ?? "",
        options: f.options.map(([value, text]) => ({ value, label: text })),
      });
    if (f.type === "json")
      return field({
        id: id(f.name),
        name: f.name,
        label: f.label,
        hint: f.hint,
        type: "textarea",
        value: v && Object.keys(v).length ? JSON.stringify(v) : "",
      });
    return field({
      id: id(f.name),
      name: f.name,
      label: f.label,
      hint: f.hint,
      value: h.showValue(v),
      attrs:
        f.type === "int"
          ? ' inputmode="numeric"'
          : f.type === "url"
            ? ' autocapitalize="none" spellcheck="false"'
            : "",
    });
  };
  return html`<form id="f-conn-${kind}" class="stack" data-kind="${kind}" novalidate>
    ${spec.config.map(control)}
    ${spec.secrets.map(
      (s) =>
        html`${field({
          id: id(s.name),
          name: s.name,
          label: s.label,
          type: "password",
          hint: have.has(s.name)
            ? "Saved. Leave empty to keep it. It is never shown again."
            : "Not set. It is stored sealed and never shown again.",
          attrs: ' autocomplete="off"',
        })}
        ${have.has(s.name)
          ? check(
              id("clear_" + s.name),
              "clear_" + s.name,
              html`Remove the saved ${s.label.toLowerCase()}`,
              false,
            )
          : ""}`,
    )}
    <div class="check">
      <input
        type="checkbox"
        id="${id("enabled")}"
        name="enabled"
        value="yes"
        ${!row?.configured || row.enabled ? raw(" checked") : ""}
      /><label for="${id("enabled")}">Switched on</label>
    </div>
    <div class="actions">
      <button class="btn btn-primary" type="submit">Save ${spec.title}</button> ${row?.configured
        ? btn(html`Remove${SR(spec.title)}`, "conn-del", { kind }, "btn btn-danger")
        : ""}
      ${kind === "MODEL" && row?.configured ? btn("Test the model", "model-test", {}, "btn") : ""}
      ${kind === "LTI"
        ? btn(
            have.has("private_key_pem") ? "Make a new signing key" : "Make the signing key",
            "lti-key",
            { has: have.has("private_key_pem") ? "1" : "" },
            "btn",
          )
        : ""}
    </div>
    ${result("out-" + kind)}
  </form>`;
}

export async function connections(ctx) {
  const { api, me } = ctx;
  guard(me, "user.manage");
  const rows = asItems(await api.get("/connectors"));
  const views = {};
  await Promise.all(
    rows
      .filter((r) => r.configured)
      .map(async (r) => {
        try {
          views[r.kind] = await api.get(`/connectors/${enc(r.kind)}`);
        } catch {
          /* shown as not set up */
        }
      }),
  );
  const open = ctx.query.kind;
  return {
    title: "Outside connections",
    nav: "system",
    body: html`${pageHeader("Outside connections", {
        sub: "Each connection lets the Lab talk to one outside service. Secrets are sealed when saved and are never shown again. None of these has been run against the live service: expect to adjust settings the first time.",
        actions: adminBack,
      })}
      <nav class="subnav" aria-label="Connections">
        <ul class="inline">
          ${h.CONNECTOR_KINDS.map(
            (k) =>
              html`<li><a href="#/admin/connections?kind=${k}">${h.CONNECTORS[k].title}</a></li>`,
          )}
        </ul>
      </nav>
      ${h.CONNECTOR_KINDS.map((kind) => {
        const spec = h.CONNECTORS[kind],
          row = rows.find((r) => r.kind === kind),
          st = h.connectorState(row),
          gaps = row?.configured ? h.connectorGaps(kind, views[kind]) : [];
        return html`<section class="panel" id="c-${kind}" aria-labelledby="h-${kind}"><h2 id="h-${kind}">${spec.title} ${badge(st.text, st.tone)}</h2>
          <p class="hint">${spec.about}</p>
          ${gaps.length ? notice("info", `Still to set before this can work: ${gaps.join(", ")}.`) : ""}
          ${kind === "OIDC" || kind === "LTI" ? html`<p class="hint">${kind === "OIDC" ? "People then sign in from the sign-in page with their institution code." : html`The LMS needs the Lab's key address. <a href="#/admin/lti">See it on the LTI page</a>.`}</p>` : ""}
          ${kind === "ONEROSTER" ? html`<p><a class="btn btn-quiet" href="#/admin/oneroster">Pull students now</a></p>` : ""}
          <details${row?.configured || open === kind ? raw(" open") : ""}><summary>${row?.configured ? "Change this connection" : "Set this connection up"}</summary>${connectorForm(kind, spec, row, views[kind])}</details></section>`;
      })}`,
    mount(root) {
      for (const kind of h.CONNECTOR_KINDS) {
        onSubmit(root, `#f-conn-${kind}`, async (d) => {
          const body = h.connectorBody(kind, d, views[kind]);
          await api.put(`/connectors/${enc(kind)}`, body);
          toast(`${h.CONNECTORS[kind].title} saved.`);
          ctx.refresh();
        });
      }
      wireActions(root, {
        "conn-del": async (d) => {
          if (
            !(await confirmAction(
              `Remove the ${h.CONNECTORS[d.kind].title} connection? Its settings and sealed secrets are deleted.`,
              { confirmText: "Remove" },
            ))
          )
            return false;
          await api.del(`/connectors/${enc(d.kind)}`);
          ctx.refresh();
          return "Connection removed.";
        },
        "model-test": async () => {
          try {
            const r = await api.post("/ai/model/test");
            show(
              root,
              "out-MODEL",
              html`${notice(
                r?.ok === false ? "error" : "success",
                r?.ok === false
                  ? `The model did not answer: ${r.detail || r.error || "no detail"}`
                  : "The model answered.",
              )}${renderData(r)}`,
            );
          } catch (e) {
            show(root, "out-MODEL", notice("error", e.detail || e.message));
          }
          return false;
        },
        "lti-key": async (d) => {
          if (
            d.has &&
            !(await confirmAction(
              "Make a new signing key? The LMS must be given the new key before launches and score returns work again.",
              { confirmText: "Make a new key" },
            ))
          )
            return false;
          try {
            const r = await api.post("/lti/key");
            show(
              root,
              "out-LTI",
              html`${notice(
                "success",
                `Key ${r.kid} made. Give the LMS the key address shown on the LTI page.`,
              )}${renderData(r.jwks)}`,
            );
          } catch (e) {
            show(root, "out-LTI", notice("error", e.detail || e.message));
          }
          return false;
        },
      });
    },
  };
}

// ================================================================================================================== OneRoster
export async function oneroster(ctx) {
  const { api, me } = ctx;
  guard(me, "user.manage");
  const [runs, conns] = await Promise.all([
    api
      .get("/oneroster/runs")
      .then(asItems)
      .catch(() => []),
    api
      .get("/connectors")
      .then(asItems)
      .catch(() => []),
  ]);
  const on = conns.find((c) => c.kind === "ONEROSTER");
  return {
    title: "Roster pull (OneRoster)",
    nav: "system",
    body: html`${pageHeader("Roster pull (OneRoster)", {
        sub: "Reads the students from the college's OneRoster service and applies them with the same all-or-nothing rules as a roster file. Students are matched to Lab accounts by e-mail; accounts are never created here.",
        actions: html`${adminBack}
          <a class="btn btn-quiet" href="#/admin/connections?kind=ONEROSTER">The connection</a>`,
      })}
      ${on?.configured && on.enabled
        ? ""
        : notice(
            "info",
            "The OneRoster connection is not set up or is switched off. Set it up under Outside connections first.",
          )}
      <section class="panel" aria-labelledby="h-os">
        <h2 id="h-os">Pull now</h2>
        <form id="f-os" class="stack" novalidate>
          ${check(
            "os-bulk",
            "confirm_bulk",
            "I have checked the numbers: allow a large number of withdrawals",
            false,
          )}
          <div class="actions">
            <button class="btn btn-primary" type="submit">Pull students now</button>
          </div>
        </form>
        ${result("os-out")}
      </section>
      <section class="panel" aria-labelledby="h-or">
        <h2 id="h-or">Earlier pulls</h2>
        ${table({
          caption: "OneRoster pulls",
          rows: runs,
          emptyText: "Nothing has been pulled yet.",
          columns: [
            { label: "When", rowHeader: true, render: (r) => dateTime(r.created_at) },
            {
              label: "Result",
              render: (r) =>
                badge(
                  r.status,
                  r.status === "APPLIED" ? "good" : r.status === "FAILED" ? "bad" : "warn",
                ),
            },
            { label: "Read", num: true, key: "fetched" },
            { label: "Applied", num: true, key: "applied" },
            {
              label: "Problems",
              render: (r) => (Array.isArray(r.errors) ? r.errors.length : r.errors || 0),
            },
          ],
        })}
      </section>`,
    mount(root) {
      onSubmit(root, "#f-os", async (d) => {
        const r = await api.post(
          "/oneroster/sync",
          d.confirm_bulk === "yes" ? { confirm_bulk: true } : {},
        );
        const { status, detail, errors, ...rest } = r || {};
        show(
          root,
          "os-out",
          html`${notice(
            status === "APPLIED" || status === "UNCHANGED"
              ? "success"
              : status === "HELD"
                ? "info"
                : "error",
            `${label(status)}${detail ? `: ${detail}` : ""}`,
          )}${Object.keys(rest).length ? renderData(rest) : ""}`,
        );
        toast("Pull finished.");
      });
    },
  };
}

// ====================================================================================================================== LTI
export async function lti(ctx) {
  const { api, me } = ctx;
  guard(me, "user.manage", "company.manage");
  const [rows, conns] = await Promise.all([
    api
      .get("/lti/passbacks")
      .then(asItems)
      .catch(() => []),
    api
      .get("/connectors")
      .then(asItems)
      .catch(() => []),
  ]);
  const on = conns.find((c) => c.kind === "LTI"),
    code = me.institution_code,
    keyUrl = code ? h.publicKeyAddress(location.origin, code) : "";
  return {
    title: "LMS launch and grade return",
    nav: "system",
    body: html`${pageHeader("LMS launch and grade return", {
        sub: "The LMS opens the Lab through LTI 1.3 and can receive a student's score back. The Lab never sends a score the assessor did not decide.",
        actions: html`${adminBack}
          <a class="btn btn-quiet" href="#/admin/connections?kind=LTI">The connection</a>`,
      })}
      ${on?.configured && on.enabled
        ? ""
        : notice(
            "info",
            "The LTI connection is not set up or is switched off. Set it up under Outside connections, and make the signing key there.",
          )}
      <section class="panel" aria-labelledby="h-key">
        <h2 id="h-key">The Lab's key address</h2>
        <p class="hint">Give this address to the LMS so it can check what the Lab signs.</p>
        ${keyUrl
          ? html`<p><code id="lti-key-url">${keyUrl}</code></p>`
          : notice("info", "Your institution code is not known, so the address cannot be shown.")}
      </section>
      <section class="panel" aria-labelledby="h-sc">
        <h2 id="h-sc">Send a score to the LMS</h2>
        <form id="f-sc" class="stack" novalidate>
          ${field({
            id: "sc-l",
            name: "launch_id",
            label: "Launch id",
            required: true,
            hint: "The id of the student's launch from the LMS.",
          })}
          <div class="inline-form">
            ${field({
              id: "sc-s",
              name: "score",
              label: "Score",
              required: true,
              attrs: ' inputmode="decimal"',
            })}${field({
              id: "sc-m",
              name: "max_score",
              label: "Out of",
              value: "100",
              attrs: ' inputmode="decimal"',
            })}
          </div>
          ${field({ id: "sc-c", name: "comment", label: "Comment (optional)" })}
          <div class="actions">
            <button class="btn btn-primary" type="submit">Send the score</button>
          </div>
        </form>
        ${result("sc-out")}
      </section>
      <section class="panel" aria-labelledby="h-pb">
        <h2 id="h-pb">Scores sent</h2>
        ${table({
          caption: "Scores sent to the LMS",
          rows,
          emptyText: "No scores have been sent.",
          columns: [
            { label: "When", rowHeader: true, render: (r) => dateTime(r.created_at || r.sent_at) },
            { label: "Launch", render: (r) => String(r.launch_id || "").slice(0, 8) },
            {
              label: "Score",
              render: (r) => `${r.score ?? ""}${r.max_score ? ` / ${r.max_score}` : ""}`,
            },
            {
              label: "Result",
              render: (r) =>
                badge(
                  r.status || (r.ok ? "SENT" : ""),
                  /FAIL|ERR/i.test(r.status || "") ? "bad" : "good",
                ),
            },
          ],
        })}
      </section>`,
    mount(root) {
      onSubmit(root, "#f-sc", async (d) => {
        const score = Number(d.score),
          max = d.max_score === "" ? 100 : Number(d.max_score);
        if (!d.launch_id.trim()) throw new Error("Enter the launch id.");
        if (!Number.isFinite(score) || score < 0)
          throw new Error("The score is a number, 0 or more.");
        if (!Number.isFinite(max) || max <= 0 || score > max)
          throw new Error("The score cannot be more than the top mark.");
        const r = await api.post(`/lti/launches/${enc(d.launch_id.trim())}/score`, {
          score,
          max_score: max,
          ...(d.comment ? { comment: d.comment } : {}),
        });
        show(root, "sc-out", html`${notice("success", "The score was sent.")}${renderData(r)}`);
        toast("Score sent.");
        ctx.refresh();
      });
    },
  };
}

// ================================================================================================================== payments
export async function payments(ctx) {
  const { api, company: c, me } = ctx,
    cid = enc(c.id),
    cur = c.currency;
  const [reqs, recv] = await Promise.all([
    api
      .get("/payments", { company_id: c.id })
      .then(asItems)
      .catch(() => []),
    api
      .get(`/companies/${cid}/receivables`, { limit: 200 })
      .then(asItems)
      .catch(() => []),
  ]);
  const open = recv.filter((i) => Number(i.outstanding_minor) > 0),
    byId = new Map(recv.map((i) => [i.id, i]));
  const key = h.newKey();
  return {
    title: "Customer payments",
    company: c,
    tab: "payments",
    body: html`${pageHeader("Customer payments", {
        sub: "Ask a customer to pay an invoice from their phone. When no real provider is set up, a simulated customer answers and no money moves.",
      })}
      <section class="panel" aria-labelledby="h-pr">
        <h2 id="h-pr">Ask for a payment</h2>
        ${open.length
          ? html`<form id="f-pay" class="stack" novalidate>
              <input type="hidden" name="idempotency_key" value="${key}" />
              <div class="field">
                <label for="pay-inv">Invoice<span class="req"> (required)</span></label
                ><select id="pay-inv" name="invoice_id" required>
                  <option value="">Choose an invoice</option>
                  ${open.map(
                    (i) =>
                      html`<option value="${i.id}">
                        ${i.number}, owes ${money(i.outstanding_minor, cur)}
                      </option>`,
                  )}
                </select>
              </div>
              ${field({
                id: "pay-ph",
                name: "phone",
                label: "Customer's mobile number",
                required: true,
                hint: "For example 0712345678.",
                attrs: ' inputmode="tel" autocomplete="off"',
              })}
              ${field({
                id: "pay-am",
                name: "amount",
                label: `Amount in ${cur} (optional)`,
                hint: "Leave empty to ask for the whole balance.",
                attrs: ' inputmode="decimal"',
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">Ask for the payment</button>
              </div>
            </form>`
          : empty(
              "No invoice is waiting for payment",
              "Open invoices appear here once a delivery has been invoiced.",
            )}${result("pay-out")}
      </section>
      <section class="panel" aria-labelledby="h-pl">
        <h2 id="h-pl">Payment requests</h2>
        ${table({
          caption: "Payment requests",
          rows: reqs,
          emptyText: "No payment has been asked for yet.",
          columns: [
            {
              label: "Invoice",
              rowHeader: true,
              render: (r) =>
                byId.get(r.invoice_id)?.number || String(r.invoice_id || "").slice(0, 8),
            },
            { label: "Amount", num: true, render: (r) => money(r.amount_minor, r.currency || cur) },
            { label: "Phone", key: "phone" },
            { label: "Provider", render: (r) => label(r.provider) },
            {
              label: "State",
              render: (r) =>
                html`${badge(r.status, h.payTone(r.status))}${r.result_desc
                  ? html` <span class="hint">${r.result_desc}</span>`
                  : ""}`,
            },
            { label: "Asked", render: (r) => dateTime(r.created_at) },
            {
              label: "Move",
              render: (r) =>
                html`${btn(
                  html`Show events${SR(`for ${byId.get(r.invoice_id)?.number || "this request"}`)}`,
                  "pay-show",
                  { id: r.id },
                  "btn btn-quiet",
                )}
                ${h.payMoves(r).includes("answer")
                  ? btn(html`Answer as the customer${SR("(sandbox)")}`, "pay-answer", { id: r.id })
                  : ""}${h.payMoves(r).includes("refresh")
                  ? btn(
                      html`Ask the provider${SR("for the result")}`,
                      "pay-refresh",
                      { id: r.id },
                      "btn btn-quiet",
                    )
                  : ""}
                ${h.payMoves(r).includes("retry")
                  ? btn(html`Post the receipt again${SR("for this payment")}`, "pay-retry", {
                      id: r.id,
                    })
                  : ""}`,
            },
          ],
        })}${result("pay-detail")}
      </section>`,
    mount(root) {
      onSubmit(root, "#f-pay", async (d) => {
        const body = h.paymentBody(d, byId.get(d.invoice_id), cur);
        const r = await api.post(`/companies/${cid}/payments`, body);
        toast(
          r.status === "PENDING"
            ? "The customer has been asked. Follow the request below."
            : `Payment request: ${label(r.status)}.`,
        );
        ctx.refresh();
      });
      wireActions(root, {
        "pay-show": async (d) => {
          const r = await api.get(`/payments/${enc(d.id)}`);
          show(
            root,
            "pay-detail",
            html`<h3>Events</h3>
              ${table({
                caption: "Payment events",
                rows: r.events || [],
                emptyText: "No events yet.",
                columns: [
                  { label: "When", rowHeader: true, render: (e) => dateTime(e.at) },
                  { label: "What happened", render: (e) => label(e.kind) },
                ],
              })}`,
          );
          return false;
        },
        "pay-answer": async (d) => {
          await api.post(`/payments/${enc(d.id)}/sandbox-answer`);
          ctx.refresh();
          return "The simulated customer answered.";
        },
        "pay-refresh": async (d) => {
          const r = await api.post(`/payments/${enc(d.id)}/refresh`);
          ctx.refresh();
          return `The provider says: ${label(r?.status || "still waiting")}.`;
        },
        "pay-retry": async (d) => {
          await api.post(`/payments/${enc(d.id)}/retry-receipt`);
          ctx.refresh();
          return "The receipt was posted.";
        },
      });
    },
  };
}

// ====================================================================================================================== fines
export async function fines(ctx) {
  const { api, me } = ctx,
    isStudent = me.role === "student",
    admin = can(me, "user.manage");
  const status = ["OPEN", "PAID", "WAIVED"].includes(ctx.query.status) ? ctx.query.status : "";
  const [policy, rows] = await Promise.all([
    api.get("/library/fine-policy").catch(() => null),
    api
      .get("/library/fines", status ? { status } : {})
      .then(asItems)
      .catch(() => []),
  ]);
  const cur = policy?.currency || "KES",
    owed = h.fineTotals(rows, "OPEN");
  const mm = (v) => (v === null || v === undefined ? "" : (Number(v) / 100).toFixed(2));
  return {
    title: isStudent ? "My library fines" : "Library fines",
    nav: isStudent ? "my-library" : "lending",
    body: html`${pageHeader(isStudent ? "My library fines" : "Library fines", {
        sub: isStudent
          ? "Fines for books returned late."
          : "Fines are worked out when a copy comes back, from the policy below.",
        actions: isStudent
          ? html`<a class="btn btn-quiet" href="#/library/mine">My library</a>`
          : html`<a class="btn btn-quiet" href="#/library/lending">Library lending</a>
              <a class="btn btn-quiet" href="#/library/isbn">ISBN lookup</a>`,
      })}
      <dl class="stats">
        ${stat("Fines now", policy?.fines_on === false ? "Off" : "On")}${stat(
          "Open fines",
          rows.filter((r) => r.status === "OPEN").length,
        )}${stat("Owed", money(owed, cur))}
      </dl>
      ${admin
        ? html`<section class="panel" aria-labelledby="h-fp">
            <h2 id="h-fp">Fine policy</h2>
            <form id="f-fp" class="stack" novalidate>
              ${field({
                id: "fp-d",
                name: "per_day",
                label: `Fine for each late day (${cur})`,
                value: mm(policy?.per_day_minor),
                required: true,
                hint: "Use 0 for no fines.",
                attrs: ' inputmode="decimal"',
              })}
              ${field({
                id: "fp-c",
                name: "cap",
                label: `Most one loan can be fined (${cur})`,
                value: mm(policy?.cap_minor),
                required: true,
                attrs: ' inputmode="decimal"',
              })}
              ${field({
                id: "fp-g",
                name: "grace_days",
                label: "Grace days before a fine starts",
                value: String(policy?.grace_days ?? 0),
                attrs: ' inputmode="numeric"',
              })}
              ${field({
                id: "fp-b",
                name: "block_at",
                label: `Stop borrowing when a student owes this much (${cur})`,
                value: policy?.block_at_minor ? mm(policy.block_at_minor) : "",
                hint: "Leave empty to never stop borrowing.",
                attrs: ' inputmode="decimal"',
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">Save the policy</button>
              </div>
            </form>
          </section>`
        : ""}
      <section class="panel" aria-labelledby="h-fl">
        <h2 id="h-fl">Fines</h2>
        <form data-nav="#/library/fines" class="inline-form">
          <div class="field">
            <label for="fl-st">Show</label
            ><select id="fl-st" name="status">
              ${[
                ["", "All fines"],
                ["OPEN", "Open"],
                ["PAID", "Paid"],
                ["WAIVED", "Waived"],
              ].map(
                ([v, t]) =>
                  html`<option value="${v}" ${v === status ? raw(" selected") : ""}>${t}</option>`,
              )}
            </select>
          </div>
          <button class="btn" type="submit">Show</button>
        </form>
        ${table({
          caption: "Library fines",
          rows,
          emptyText: "There are no fines.",
          columns: [
            { label: "Book", rowHeader: true, key: "title" },
            ...(isStudent ? [] : [{ label: "Student", key: "student_name" }]),
            { label: "Days late", num: true, key: "days_late" },
            { label: "Amount", num: true, render: (r) => money(r.amount_minor, cur) },
            {
              label: "State",
              render: (r) =>
                badge(
                  r.status,
                  r.status === "OPEN" ? "warn" : r.status === "PAID" ? "good" : "muted",
                ),
            },
            { label: "Assessed", render: (r) => date(r.assessed_at) },
            { label: "Note", key: "note" },
            ...(isStudent
              ? []
              : [
                  {
                    label: "Settle",
                    render: (r) =>
                      html`${h.fineMoves(r).includes("PAID")
                        ? btn(html`Mark paid${SR(`for ${r.title}`)}`, "fine-paid", { id: r.id })
                        : ""}${h.fineMoves(r).includes("WAIVED")
                        ? btn(
                            html`Waive${SR(`the fine for ${r.title}`)}`,
                            "fine-waive",
                            { id: r.id },
                            "btn btn-quiet",
                          )
                        : ""}`,
                  },
                ]),
          ],
        })}
      </section>`,
    mount(root) {
      onSubmit(root, "#f-fp", async (d) => {
        await api.put("/library/fine-policy", h.finePolicyBody(d, cur));
        toast("Fine policy saved.");
        ctx.refresh();
      });
      wireActions(root, {
        "fine-paid": async (d) => {
          if (
            !(await confirmAction("Mark this fine as paid?", {
              confirmText: "Mark paid",
              danger: false,
            }))
          )
            return false;
          await api.post(`/library/fines/${enc(d.id)}/settle`, { how: "PAID" });
          ctx.refresh();
          return "Fine marked paid.";
        },
        "fine-waive": async (d) => {
          const note = await askText("Waive this fine", {
            label: "Why is it waived?",
            confirmText: "Waive the fine",
            check: (v) => (v.trim() ? "" : "Give the reason."),
          });
          if (note === null || note === undefined) return false;
          await api.post(`/library/fines/${enc(d.id)}/settle`, { how: "WAIVED", note });
          ctx.refresh();
          return "Fine waived.";
        },
      });
    },
  };
}

// ======================================================================================================================= ISBN
export async function isbn(ctx) {
  const { api, me } = ctx;
  staffOnly(me);
  const items = await api.listAll("/library/items", {}, 400).catch(() => []);
  return {
    title: "ISBN lookup",
    nav: "lending",
    body: html`${pageHeader("ISBN lookup", {
        sub: "Look a book up in the catalogue service, or fill the blank fields of a catalogue item from it. Fields that already have a value are never overwritten.",
        actions: html`<a class="btn btn-quiet" href="#/library/catalogue">Catalogue</a> ${can(
            me,
            "user.manage",
          )
            ? html`<a class="btn btn-quiet" href="#/admin/connections?kind=ISBN">The connection</a>`
            : ""}`,
      })}
      <section class="panel" aria-labelledby="h-lk">
        <h2 id="h-lk">Look up an ISBN</h2>
        <form id="f-lk" class="inline-form" novalidate>
          ${field({
            id: "lk-n",
            name: "isbn",
            label: "ISBN",
            required: true,
            hint: "10 or 13 digits; hyphens are fine.",
            attrs: ' inputmode="text" autocomplete="off"',
          })}<button class="btn btn-primary" type="submit">Look it up</button>
        </form>
        ${result("lk-out")}
      </section>
      <section class="panel" aria-labelledby="h-en">
        <h2 id="h-en">Fill an item's blank fields</h2>
        ${items.length
          ? html`<form id="f-en" class="inline-form" novalidate>
              <div class="field">
                <label for="en-i">Catalogue item<span class="req"> (required)</span></label
                ><select id="en-i" name="item_id" required>
                  <option value="">Choose an item</option>
                  ${items.map(
                    (i) =>
                      html`<option value="${i.id}">
                        ${i.title}${i.isbn ? ` (${i.isbn})` : ""}
                      </option>`,
                  )}
                </select>
              </div>
              <button class="btn" type="submit">Fill the blanks</button>
            </form>`
          : empty(
              "The catalogue is empty",
              "Import or add items first.",
              html`<a class="btn" href="#/library/catalogue">Catalogue</a>`,
            )}${result("en-out")}
      </section>`,
    mount(root) {
      onSubmit(root, "#f-lk", async (d) => {
        const n = h.isbnCheck(d.isbn);
        if (!n) throw new Error("That is not a valid ISBN. Check the digits.");
        const r = await api.get(`/library/isbn/${enc(n)}`);
        show(root, "lk-out", html`${notice("success", "Found.")}${renderData(r)}`);
      });
      onSubmit(root, "#f-en", async (d) => {
        if (!d.item_id) throw new Error("Choose the item.");
        const r = await api.post(`/library/items/${enc(d.item_id)}/enrich`);
        show(
          root,
          "en-out",
          html`${notice("success", "The item was updated from the catalogue.")}${renderData(r)}`,
        );
        toast("Item updated.");
      });
    },
  };
}

// ================================================================================================================ references
export async function references(ctx) {
  const { api, me } = ctx;
  guard(me, "competency.manage");
  const status = ["PROPOSED", "VERIFIED", "REJECTED", "RETIRED"].includes(ctx.query.status)
    ? ctx.query.status
    : "";
  const [cov, refs] = await Promise.all([
    api.get("/curriculum/references/coverage"),
    api.get("/curriculum/references", status ? { status } : {}).then(asItems),
  ]);
  const rows = cov.items || [],
    names = new Map(rows.map((r) => [r.mapping_id, `${r.competency_code}: ${r.task}`]));
  return {
    title: "Verified official references",
    nav: "admin-mappings",
    body: html`${pageHeader("Verified official references", {
        sub: "A task mapping may cite an official document (TVETA, CDACC). A reference is proposed with its source, then verified by a different person. The Lab never fills a reference in for you.",
        actions: html`<a class="btn btn-quiet" href="#/admin/curriculum/mappings"
          >Task mappings</a
        >`,
      })}
      <dl class="stats">
        ${stat("Mappings", cov.mappings)}${stat("Verified", cov.verified)}${stat(
          "Typed, not verified",
          cov.typed_not_verified,
        )}${stat("No reference", cov.none)}
      </dl>
      <section class="panel" aria-labelledby="h-pp">
        <h2 id="h-pp">Propose a reference</h2>
        ${rows.length
          ? html`<form id="f-ref" class="stack" novalidate>
              <div class="field">
                <label for="rf-m">Task mapping<span class="req"> (required)</span></label
                ><select id="rf-m" name="mapping_id" required>
                  <option value="">Choose a mapping</option>
                  ${rows.map(
                    (r) =>
                      html`<option value="${r.mapping_id}">
                        ${r.competency_code}: ${r.task}
                      </option>`,
                  )}
                </select>
              </div>
              ${field({
                id: "rf-c",
                name: "reference_code",
                label: "Reference code",
                required: true,
              })}${field({
                id: "rf-t",
                name: "document_title",
                label: "Title of the official document",
                required: true,
              })}
              ${field({
                id: "rf-e",
                name: "edition",
                label: "Edition or year",
                required: true,
              })}${field({
                id: "rf-u",
                name: "source_url",
                label: "Where the document is published",
                required: true,
                hint: "An https address on an official site.",
                attrs: ' autocapitalize="none" spellcheck="false"',
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">Propose it</button>
              </div>
            </form>`
          : empty(
              "There are no task mappings yet",
              "Map a competency to a task first.",
              html`<a class="btn" href="#/admin/curriculum/mappings">Task mappings</a>`,
            )}
      </section>
      <section class="panel" aria-labelledby="h-cv">
        <h2 id="h-cv">Coverage</h2>
        ${table({
          caption: "Reference coverage per mapping",
          rows,
          emptyText: "No mappings.",
          columns: [
            { label: "Competency", rowHeader: true, key: "competency_code" },
            { label: "Task", key: "task" },
            { label: "Reference typed in", render: (r) => r.official_reference || "" },
            {
              label: "State",
              render: (r) => badge(h.coverageText(r.state), h.coverageTone(r.state)),
            },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-rl">
        <h2 id="h-rl">References</h2>
        <form data-nav="#/admin/curriculum/references" class="inline-form">
          <div class="field">
            <label for="rl-st">Show</label
            ><select id="rl-st" name="status">
              ${[
                ["", "All"],
                ["PROPOSED", "Waiting to be verified"],
                ["VERIFIED", "Verified"],
                ["REJECTED", "Rejected"],
                ["RETIRED", "Retired"],
              ].map(
                ([v, t]) =>
                  html`<option value="${v}" ${v === status ? raw(" selected") : ""}>${t}</option>`,
              )}
            </select>
          </div>
          <button class="btn" type="submit">Show</button>
        </form>
        ${table({
          caption: "Official references",
          rows: refs,
          emptyText: "No references.",
          columns: [
            {
              label: "Mapping",
              rowHeader: true,
              render: (r) => names.get(r.mapping_id) || String(r.mapping_id).slice(0, 8),
            },
            {
              label: "Reference",
              render: (r) => html`${r.reference_code}, ${r.document_title} (${r.edition})`,
            },
            {
              label: "Source",
              render: (r) =>
                html`<a href="${r.source_url}" rel="noopener noreferrer" target="_blank"
                  >Open the source${SR("(opens a new tab)")}</a
                >`,
            },
            { label: "State", render: (r) => badge(r.status, h.REF_TONE[r.status] || "neutral") },
            {
              label: "Move",
              render: (r) => {
                const mv = h.refMoves(r, me);
                return html`${mv.includes("verify")
                  ? btn(html`Verify${SR(r.reference_code)}`, "ref-verify", { id: r.id })
                  : ""}${mv.includes("reject")
                  ? btn(
                      html`Reject${SR(r.reference_code)}`,
                      "ref-reject",
                      { id: r.id },
                      "btn btn-quiet",
                    )
                  : ""}${mv.includes("retire")
                  ? btn(
                      html`Retire${SR(r.reference_code)}`,
                      "ref-retire",
                      { id: r.id },
                      "btn btn-quiet",
                    )
                  : ""}${r.status === "PROPOSED" && !mv.includes("verify")
                  ? html`<span class="hint">A different person verifies it.</span>`
                  : ""}`;
              },
            },
          ],
        })}
      </section>`,
    mount(root) {
      onSubmit(root, "#f-ref", async (d) => {
        await api.post(
          `/competencies/mappings/${enc(d.mapping_id)}/references`,
          h.referenceBody(d),
        );
        toast("Reference proposed.");
        ctx.refresh();
      });
      const move = (path, title, ok, okText) => async (d) => {
        const note = await askText(title, {
          label: "Note",
          confirmText: okText,
          check: (v) => (v.trim() ? "" : "Write a note."),
        });
        if (note === null || note === undefined) return false;
        const body = { note };
        if (path === "verify")
          body.check_link = await confirmAction(
            "Should the Lab also check that the source address opens? It needs to reach the internet. Skip it if you opened the source yourself.",
            { confirmText: "Check the address", cancelText: "Skip the check", danger: false },
          );
        await api.post(`/curriculum/references/${enc(d.id)}/${path}`, body);
        ctx.refresh();
        return ok;
      };
      wireActions(root, {
        "ref-verify": move(
          "verify",
          "Verify this reference: say what you checked",
          "Reference verified.",
          "Verify",
        ),
        "ref-reject": move(
          "reject",
          "Reject this reference: say why",
          "Reference rejected.",
          "Reject",
        ),
        "ref-retire": move(
          "retire",
          "Retire this reference: say why",
          "Reference retired.",
          "Retire",
        ),
      });
    },
  };
}

// ================================================================================================================ rubric map
export async function rubricMap(ctx) {
  const { api, me } = ctx;
  guard(me, "competency.manage");
  const comps = await api.listAll("/competencies", {}, 400).catch(() => []),
    sel = comps.find((c) => c.id === ctx.query.competency);
  let criteria = [],
    map = null;
  if (sel) {
    const versions = await api
      .get(`/competencies/${enc(sel.id)}/rubric/versions`)
      .then(asItems)
      .catch(() => []);
    const latest = [...versions].sort((a, b) => Number(b.version || 0) - Number(a.version || 0))[0];
    criteria = latest?.criteria || [];
    map = await api.get(`/competencies/${enc(sel.id)}/portal-rubric-map`).catch(() => null);
  }
  const saved = new Map((map?.items || []).map((i) => [i.criterion_id, i]));
  return {
    title: "Portal rubric map",
    nav: "admin-mappings",
    body: html`${pageHeader("Portal rubric map", {
        sub: "The portal scores a competency on numeric criteria. Map each Lab criterion to one of them. A met criterion is sent as full points and a not-met one as 0. A criterion with no mapping is left out and named.",
        actions: html`<a class="btn btn-quiet" href="#/admin/curriculum/mappings"
          >Task mappings</a
        >`,
      })}
      <form data-nav="#/admin/curriculum/rubric-map" class="inline-form">
        <div class="field">
          <label for="rm-c">Competency</label
          ><select id="rm-c" name="competency">
            <option value="">Choose a competency</option>
            ${comps.map(
              (c) =>
                html`<option value="${c.id}" ${sel?.id === c.id ? raw(" selected") : ""}>
                  ${c.code} ${c.title}
                </option>`,
            )}
          </select>
        </div>
        <button class="btn" type="submit">Open</button>
      </form>
      ${!sel
        ? ""
        : !criteria.length
          ? notice("info", "This competency has no rubric yet. Publish one first.")
          : html` ${map?.unmapped_criteria?.length
                ? notice(
                    "info",
                    `Not mapped yet: ${map.unmapped_criteria.map((id) => h.critLabel(criteria.find((c) => c.id === id) || { id })).join(", ")}.`,
                  )
                : map?.items?.length
                  ? notice("success", "Every criterion is mapped.")
                  : ""}
              <form id="f-rm" class="stack" novalidate>
                <fieldset>
                  <legend>Criteria of ${sel.code}</legend>
                  ${criteria.map(
                    (c) =>
                      html`<div class="inline-form">
                        <p><strong>${h.critLabel(c)}</strong></p>
                        ${field({
                          id: `pid-${c.id}`,
                          name: `pid-${c.id}`,
                          label: html`Portal criterion for ${h.critLabel(c)}`,
                          value: saved.get(c.id)?.portal_criterion_id || "",
                        })}
                        ${field({
                          id: `pts-${c.id}`,
                          name: `pts-${c.id}`,
                          label: html`Points for ${h.critLabel(c)}`,
                          value: saved.get(c.id)?.max_points ?? "",
                          attrs: ' inputmode="numeric"',
                        })}
                      </div>`,
                  )}
                </fieldset>
                <div class="actions">
                  <button class="btn btn-primary" type="submit">Save the map</button>
                </div>
              </form>`}`,
    mount(root) {
      onSubmit(root, "#f-rm", async (d) => {
        await api.put(`/competencies/${enc(sel.id)}/portal-rubric-map`, {
          items: h.rubricMapItems(criteria, d),
        });
        toast("Rubric map saved.");
        ctx.refresh();
      });
    },
  };
}

// ============================================================================================================ attendance import
export async function attendanceImport(ctx) {
  const { api, me } = ctx;
  staffOnly(me);
  const vid = enc(ctx.params.vid);
  const [imports, conns] = await Promise.all([
    api
      .get(`/videos/${vid}/attendance/imports`)
      .then(asItems)
      .catch(() => []),
    can(me, "user.manage")
      ? api
          .get("/connectors")
          .then(asItems)
          .catch(() => [])
      : Promise.resolve([]),
  ]);
  const zoom = conns.find((c) => c.kind === "ZOOM");
  return {
    title: "Import attendance",
    nav: "videos",
    body: html`${pageHeader("Import attendance", {
        sub: "Bring in the attendance report from Zoom, Teams or Meet. People are matched to students by e-mail. A mark a member of staff has already set is kept.",
        actions: html`<a class="btn btn-quiet" href="#/videos/${ctx.params.vid}/attendance"
          >Attendance</a
        >`,
      })}
      <section class="panel" aria-labelledby="h-im">
        <h2 id="h-im">Import a report file</h2>
        <form id="f-im" class="stack" novalidate>
          <div class="field">
            <label for="im-f">Report file (CSV)<span class="req"> (required)</span></label
            ><input id="im-f" name="file" type="file" accept=".csv,text/csv,text/plain" />
            <p class="hint">Up to about 700 KB.</p>
          </div>
          ${field({
            id: "im-m",
            name: "min_present",
            label: "Minutes present to count as attended (optional)",
            attrs: ' inputmode="numeric"',
          })}
          <div class="actions">
            <button class="btn btn-primary" type="submit">Import the report</button>
          </div>
        </form>
        ${result("im-out")}
      </section>
      <section class="panel" aria-labelledby="h-zm">
        <h2 id="h-zm">Read it from Zoom</h2>
        ${zoom && !(zoom.configured && zoom.enabled)
          ? notice(
              "info",
              "The Zoom connection is not set up or is switched off. An administrator sets it under Outside connections.",
            )
          : ""}
        <form id="f-zm" class="inline-form" novalidate>
          ${field({
            id: "zm-i",
            name: "meeting_id",
            label: "Zoom meeting id",
            required: true,
            attrs: ' inputmode="numeric"',
          })}${field({
            id: "zm-m",
            name: "min_present",
            label: "Minutes present (optional)",
            attrs: ' inputmode="numeric"',
          })}<button class="btn" type="submit">Read from Zoom</button>
        </form>
        ${result("zm-out")}
      </section>
      <section class="panel" aria-labelledby="h-il">
        <h2 id="h-il">Earlier imports</h2>
        ${table({
          caption: "Attendance imports",
          rows: imports,
          emptyText: "Nothing has been imported for this session.",
          columns: [
            { label: "When", rowHeader: true, render: (r) => dateTime(r.created_at) },
            { label: "From", render: (r) => label(r.source) },
            { label: "Rows", num: true, key: "rows" },
            { label: "Matched", num: true, key: "matched" },
            {
              label: "Not matched",
              num: true,
              render: (r) => (Array.isArray(r.unmatched) ? r.unmatched.length : r.unmatched || 0),
            },
          ],
        })}
      </section>`,
    mount(root) {
      const outcome = (r) =>
        html`${notice(
          "success",
          `${r.matched} of ${r.rows} rows matched a student.${r.kept_staff_marks ? ` ${r.kept_staff_marks} marks set by staff were kept.` : ""}`,
        )}${(r.unmatched || []).length
          ? html`<h3>Not matched</h3>
              <ul>
                ${(r.unmatched || [])
                  .slice(0, 50)
                  .map((u) => html`<li>${typeof u === "string" ? u : JSON.stringify(u)}</li>`)}
              </ul>`
          : ""}`;
      onSubmit(root, "#f-im", async (d, form) => {
        const file = form.querySelector("#im-f").files?.[0],
          problem = h.reportProblem(file);
        if (problem) throw new Error(problem);
        const b64 = await new Promise((res, rej) => {
          const fr = new FileReader();
          fr.onload = () => res(h.stripDataUrl(fr.result));
          fr.onerror = () => rej(new Error("The file could not be read."));
          fr.readAsDataURL(file);
        });
        const mp = h.minPresent(d.min_present),
          r = await api.post(`/videos/${vid}/attendance/import`, {
            report_b64: b64,
            ...(mp ? { min_present: mp } : {}),
          });
        show(root, "im-out", outcome(r));
        toast("Report imported.");
      });
      onSubmit(root, "#f-zm", async (d) => {
        if (!d.meeting_id.trim()) throw new Error("Enter the Zoom meeting id.");
        const mp = h.minPresent(d.min_present),
          r = await api.post(`/videos/${vid}/attendance/pull-zoom`, {
            meeting_id: d.meeting_id.trim(),
            ...(mp ? { min_present: mp } : {}),
          });
        show(root, "zm-out", outcome(r));
        toast("Attendance read from Zoom.");
      });
    },
  };
}

// ====================================================================================================== sign-in with the provider
export async function identities(ctx) {
  const { api } = ctx;
  const rows = await api
    .get("/me/identities")
    .then(asItems)
    .catch(() => []);
  return {
    title: "Linked sign-in",
    nav: "security",
    body: html`${pageHeader("Linked sign-in", {
        sub: "Link your institution's account to this one, so you can sign in with it. Your Lab password keeps working.",
        actions: html`<a class="btn btn-quiet" href="#/security">Account and security</a>`,
      })}
      <section class="panel" aria-labelledby="h-id">
        <h2 id="h-id">Linked accounts</h2>
        ${table({
          caption: "Linked provider accounts",
          rows,
          emptyText: "No provider account is linked.",
          columns: [
            { label: "Provider", rowHeader: true, key: "issuer" },
            { label: "E-mail", key: "email" },
            { label: "Linked", render: (r) => dateTime(r.created_at) },
            {
              label: "Last used",
              render: (r) => (r.last_login ? dateTime(r.last_login) : "never"),
            },
          ],
        })}
        <div class="actions">
          ${btn("Link my institution account", "id-link")}${rows.length
            ? btn("Unlink", "id-unlink", {}, "btn btn-danger")
            : ""}
        </div>
      </section>`,
    mount(root) {
      wireActions(root, {
        "id-link": async () => {
          const r = await api.post("/me/identities/link");
          if (!r?.authorization_url)
            throw new Error("The provider did not give an address to go to.");
          location.assign(r.authorization_url);
          return false;
        },
        "id-unlink": async () => {
          if (
            !(await confirmAction(
              "Unlink your institution account? You can still sign in with your password.",
              { confirmText: "Unlink" },
            ))
          )
            return false;
          await api.del("/me/identities");
          ctx.refresh();
          return "Unlinked.";
        },
      });
    },
  };
}

// The provider sends the person here. The code is single use, so it is sent once and the address is cleaned.
export async function oidcCallback(ctx) {
  const { api, session } = ctx,
    got = h.oidcReturn("?" + new URLSearchParams(ctx.query || {}).toString());
  const wrap = (inner) => ({
    title: "Signing in",
    bare: true,
    body: html`<div class="login">
      <div class="login-card">
        <h1 id="page-title" tabindex="-1">Signing in with your institution</h1>
        ${inner}
      </div>
    </div>`,
  });
  if (!got || got.error)
    return wrap(
      html`${notice(
          "error",
          got?.error ||
            "The provider did not send back a sign-in. Start again from the sign-in page.",
        )}
        <p><a class="btn" href="#/login">Back to sign-in</a></p>`,
    );
  let out = null;
  try {
    const r = await api.request("POST", "/auth/oidc/callback", {
      body: { state: got.state, code: got.code },
      auth: false,
    }); // no bearer: a refused code must show its own message, not sign the person out
    api.setToken(r.token);
    session.companies.clear();
    session.list = null;
    await session.load();
    ctx.nav(session.me?.limited ? "#/security?enrol=1" : "#/");
    out = wrap(html`<p role="status">Signed in. Taking you to the Lab.</p>`);
  } catch (e) {
    out = wrap(
      html`${notice("error", h.oidcErrorText(e))}
        <p><a class="btn" href="#/login">Back to sign-in</a></p>`,
    );
  }
  return out;
}

// ============================================================================================================= bad-debt write-offs
// A write-off is asked for by one person and approved by a different one; approval posts a credit note against bad-debt expense.
export async function writeOffs(ctx) {
  const { api, company: c, me } = ctx,
    cid = enc(c.id),
    cur = c.currency;
  const [recs, custs] = await Promise.all([
    api
      .get(`/companies/${cid}/records`, { kind: "bad_debt_writeoff", limit: 100 })
      .then(asItems)
      .catch(() => []),
    api.listAll(`/companies/${cid}/customers`).catch(() => []),
  ]);
  const names = new Map(custs.map((x) => [x.id, x.name])),
    mine = me.user_id || me.id;
  const dataOf = (r) =>
    typeof r.data === "string"
      ? (() => {
          try {
            return JSON.parse(r.data);
          } catch {
            return {};
          }
        })()
      : r.data || {};
  return {
    title: "Bad-debt write-offs",
    company: c,
    tab: "receivables",
    body: html`${pageHeader("Bad-debt write-offs", {
        sub: "Ask to write off money a customer will not pay. A different person approves it. Approval posts a credit note and charges bad-debt expense.",
        actions: html`<a class="btn btn-quiet" href="#/c/${c.id}/receivables">Receivables</a>`,
      })}
      <section class="panel" aria-labelledby="h-wo">
        <h2 id="h-wo">Ask for a write-off</h2>
        ${custs.length
          ? html`<form id="f-wo" class="stack" novalidate>
              <div class="field">
                <label for="wo-c">Customer<span class="req"> (required)</span></label
                ><select id="wo-c" name="customer" required>
                  <option value="">Choose a customer</option>
                  ${custs.map((x) => html`<option value="${x.id}">${x.name}</option>`)}
                </select>
              </div>
              ${field({
                id: "wo-a",
                name: "amount",
                label: `Amount (${cur})`,
                required: true,
                attrs: ' inputmode="decimal"',
              })}${field({
                id: "wo-r",
                name: "reason",
                label: "Why it will not be paid",
                required: true,
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">Ask for the write-off</button>
              </div>
            </form>`
          : empty("There are no customers yet", "Add a customer first.")}
      </section>
      <section class="panel" aria-labelledby="h-wl">
        <h2 id="h-wl">Requests</h2>
        ${table({
          caption: "Write-off requests",
          rows: recs,
          emptyText: "No write-off has been asked for.",
          columns: [
            {
              label: "Customer",
              rowHeader: true,
              render: (r) =>
                names.get(dataOf(r).customer) || String(dataOf(r).customer || "").slice(0, 8),
            },
            { label: "Amount", num: true, render: (r) => money(dataOf(r).amount_minor, cur) },
            { label: "Reason", render: (r) => dataOf(r).reason || "" },
            {
              label: "State",
              render: (r) =>
                badge(
                  r.status,
                  r.status === "PENDING" ? "warn" : r.status === "APPROVED" ? "good" : "muted",
                ),
            },
            {
              label: "Move",
              render: (r) =>
                r.status !== "PENDING"
                  ? ""
                  : r.created_by === mine
                    ? html`<span class="hint">A different person approves it.</span>`
                    : btn(html`Approve${SR("this write-off")}`, "wo-approve", { id: r.id }),
            },
          ],
        })}
      </section>`,
    mount(root) {
      onSubmit(root, "#f-wo", async (d) => {
        const minor = toMinor(d.amount, cur);
        if (!minor || minor <= 0) throw new Error("Enter the amount as a number such as 1500.00.");
        if (!d.customer) throw new Error("Choose the customer.");
        if (!d.reason.trim()) throw new Error("Say why it will not be paid.");
        await api.post(`/companies/${cid}/records`, {
          kind: "bad_debt_writeoff",
          data: { customer: d.customer, amount_minor: minor, reason: d.reason.trim() },
        });
        toast("Write-off asked for.");
        ctx.refresh();
      });
      wireActions(root, {
        "wo-approve": async (d) => {
          if (
            !(await confirmAction(
              "Approve this write-off? It posts a credit note and charges bad-debt expense.",
              { confirmText: "Approve", danger: true },
            ))
          )
            return false;
          await api.post(`/companies/${cid}/records/${enc(d.id)}/approve-write-off`, {
            date: today(),
          });
          ctx.refresh();
          return "Write-off approved and posted.";
        },
      });
    },
  };
}
