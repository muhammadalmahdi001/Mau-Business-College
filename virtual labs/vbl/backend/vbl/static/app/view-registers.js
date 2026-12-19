// Batch 36: one generic screen set for every register kind (company registers and institution registers). The kind catalogue from the server
// (GET /records/kinds, /institution-records/kinds) says what fields a kind has; the engine on the server enforces the rules and says why when it refuses.
import { html } from "./html.js";
import { pageHeader, table, notice, field, statusBadge, empty } from "./components.js";
import { toast, confirmAction } from "./dom.js";
import { date, label, money, dateTime } from "./format.js";
import { companyHref } from "./layout.js";
import { formFields, mountForm, wireActions } from "./forms.js";

const enc = encodeURIComponent;
const TEXTY = {
  text: "text",
  int: "number",
  pct: "number",
  score15: "number",
  num: "decimal",
  money: "money",
  bool: "bool",
  date: "date",
  dt: "text",
  textlist: "list",
  json: "json",
};
const LOOKUP = {
  emp: "employees",
  cust: "customers",
  supp: "suppliers",
  prod: "products",
  dept: "org",
  user: "users",
  prog: "programmes",
  student: "students",
};

// Pure: catalogue field -> form field. `lists` holds {type: [{value,label}]} for lookups.
export function toFormField(f, lists = {}, value) {
  const base = {
    name: f.name,
    label: label(f.name.replace(/_minor$/, "")),
    required: f.required,
    value,
  };
  if (f.type === "enum")
    return {
      ...base,
      type: "select",
      options: f.options.map((o) => ({ value: o, label: label(o) })),
    };
  if (lists[f.type]) return { ...base, type: "lookup", options: lists[f.type] };
  if (f.type === "ref" && f.ref && lists["ref:" + f.ref])
    return { ...base, type: "lookup", options: lists["ref:" + f.ref] };
  if (
    f.type === "ref" ||
    LOOKUP[f.type] ||
    f.type === "unit" ||
    f.type === "comp" ||
    f.type === "cohort"
  )
    return {
      ...base,
      type: "text",
      hint: f.ref ? `The id of a ${label(f.ref)} record.` : "An id.",
    };
  if (f.type === "dt")
    return { ...base, type: "text", hint: "A date and time such as 2026-03-01T09:30." };
  return { ...base, type: TEXTY[f.type] || "text" };
}

export async function lookupLists(api, c, kind) {
  const need = new Set(kind.fields.map((f) => f.type));
  const L = {},
    get = (p) => api.listAll(p).catch(() => []);
  if (need.has("unit")) {
    const progs = await get("/programmes");
    L.unit = (await Promise.all(progs.map((p) => get(`/programmes/${enc(p.id)}/units`))))
      .flat()
      .map((u) => ({ value: u.id, label: `${u.code} ${u.name}` }));
  }
  if (need.has("comp"))
    L.comp = (await api.listAll("/competencies", {}, 500).catch(() => [])).map((x) => ({
      value: x.id,
      label: `${x.code} ${x.title}`,
    }));
  if (need.has("cohort"))
    L.cohort = (await get("/cohorts")).map((x) => ({ value: x.id, label: x.name }));
  if (!c) return L;
  for (const f of kind.fields)
    if (f.type === "ref" && f.ref && !L["ref:" + f.ref]) {
      const r = await api
        .get(`/companies/${enc(c.id)}/records`, { kind: f.ref, limit: 100 })
        .catch(() => ({ items: [] }));
      L["ref:" + f.ref] = (r.items || []).map((x) => ({
        value: x.id,
        label: `${label(f.ref)}: ${Object.values(x.data || {}).find((v) => typeof v === "string") || x.id.slice(0, 8)}`,
      }));
    }
  const base = `/companies/${enc(c.id)}`;
  if (need.has("emp"))
    L.emp = (await get(`${base}/employees`)).map((e) => ({ value: e.id, label: e.name }));
  if (need.has("cust"))
    L.cust = (await get(`${base}/customers`)).map((e) => ({ value: e.id, label: e.name }));
  if (need.has("supp"))
    L.supp = (await get(`${base}/suppliers`)).map((e) => ({ value: e.id, label: e.name }));
  if (need.has("prod"))
    L.prod = (await get(`${base}/products`)).map((e) => ({
      value: e.id,
      label: `${e.sku} ${e.name}`,
    }));
  if (need.has("dept")) {
    const o = await api.get(`${base}/org`).catch(() => []);
    L.dept = (o || []).map((d) => ({ value: d.id, label: d.name }));
  }
  return L;
}

const cell = (v) =>
  v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
const summary = (r, n = 4) =>
  Object.entries(r.data || {})
    .filter(([, v]) => v !== null && typeof v !== "object")
    .slice(0, n);

function screens(mode) {
  const inst = mode === "inst";
  const api0 = (c) => (inst ? "/institution-records" : `/companies/${enc(c.id)}/records`);
  const href = (c, path = "", q) =>
    inst
      ? `#/registers${path}${q ? "?" + new URLSearchParams(q) : ""}`
      : companyHref(c.id, "/records" + path, q);
  const shell = (ctx, title, body, mount) => ({
    title,
    ...(inst ? { nav: "registers" } : { company: ctx.company, tab: "records" }),
    body,
    mount,
  });
  const catalogue = (api) =>
    api.get(inst ? "/institution-records/kinds" : "/records/kinds").then((r) => r.items);

  async function list(ctx) {
    const { api, company: c, query } = ctx,
      kinds = await catalogue(api);
    const kind = kinds.find((k) => k.kind === query.kind);
    const rows = kind
      ? (await api.get(api0(c), { kind: kind.kind, status: query.status, limit: 100 })).items
      : [];
    return shell(
      ctx,
      inst ? "Registers" : "Records",
      html`${pageHeader(inst ? "Institution registers" : "Company records", {
          sub: "Pick a kind of record to see what has been recorded.",
          actions: kind
            ? html`<a class="btn btn-primary" href="${href(c, "/new", { kind: kind.kind })}"
                >New ${label(kind.kind)}</a
              >`
            : "",
        })}
        <form class="filters" data-nav="${href(c)}" aria-label="Record kind">
          ${field({
            id: "kind",
            name: "kind",
            label: "Kind",
            required: true,
            options: [
              { value: "", label: "Choose..." },
              ...kinds.map((k) => ({ value: k.kind, label: label(k.kind) })),
            ],
            value: query.kind || "",
          })}
          ${kind
            ? field({
                id: "status",
                name: "status",
                label: "Status",
                options: [
                  { value: "", label: "Any" },
                  ...kind.statuses.map((s) => ({ value: s, label: label(s) })),
                ],
                value: query.status || "",
              })
            : ""}<button class="btn" type="submit">Show</button>
        </form>
        ${kind
          ? table({
              caption: label(kind.kind),
              rows,
              emptyText: "Nothing recorded yet.",
              columns: [
                {
                  label: "Record",
                  rowHeader: true,
                  render: (r) =>
                    html`<a href="${href(c, "/" + enc(r.id))}"
                      >${summary(r, 1)
                        .map(([, v]) => cell(v))
                        .join("") || r.id.slice(0, 8)}</a
                    >`,
                },
                {
                  label: "Details",
                  render: (r) =>
                    summary(r)
                      .slice(1)
                      .map(([k, v]) => `${label(k)}: ${cell(v)}`)
                      .join(" · "),
                },
                { label: "Status", render: (r) => statusBadge(r.status) },
                { label: "Updated", render: (r) => dateTime(r.updated_at) },
              ],
            })
          : empty(
              "Choose a kind",
              `There are ${kinds.length} kinds. Each has its own fields and workflow.`,
            )}`,
    );
  }

  async function create(ctx) {
    const { api, company: c, query } = ctx,
      kinds = await catalogue(api),
      kind = kinds.find((k) => k.kind === query.kind);
    if (!kind && !query.kind) {
      ctx.nav(href(c, ""));
      return shell(
        ctx,
        "Choose a kind",
        empty("Choose a kind", "Pick the kind of record you want to create from the list."),
      );
    } // a link without ?kind= goes to the picker, not a 404
    if (!kind) throw Object.assign(new Error("unknown kind"), { status: 404 });
    const lists = await lookupLists(api, c, kind),
      fields = kind.fields.map((f) => toFormField(f, lists, f.default));
    return shell(
      ctx,
      `New ${label(kind.kind)}`,
      html`${pageHeader(`New ${label(kind.kind)}`, {
          sub: kind.key ? `Must be unique by ${kind.key.map(label).join(" and ")}.` : undefined,
          actions: html`<a class="btn btn-quiet" href="${href(c, "", { kind: kind.kind })}"
            >Cancel</a
          >`,
        })}
        ${kind.method_only
          ? notice(
              "info",
              "This kind is normally created by its own screen or operation; the server may refuse a direct create.",
            )
          : ""}
        <form id="rec-new" class="stack" novalidate>
          ${formFields("rn", fields, c?.currency)}
          <div class="actions"><button class="btn btn-primary" type="submit">Create</button></div>
        </form>`,
      (root) =>
        mountForm(root, "#rec-new", fields, c?.currency, async (b) => {
          const r = await ctx.api.post(api0(c), { kind: kind.kind, data: b });
          toast("Created.");
          ctx.nav(href(c, "/" + enc(r.id)));
        }),
    );
  }

  async function detail(ctx) {
    const { api, company: c, params } = ctx,
      [kinds, r] = await Promise.all([catalogue(api), api.get(`${api0(c)}/${enc(params.rid)}`)]);
    const kind = kinds.find((k) => k.kind === r.kind),
      next = kind?.flow[r.status] || [],
      editable = kind?.editable_in.includes(r.status);
    const [comments, hist, lists] = await Promise.all([
      inst
        ? { items: [] }
        : api.get(`${api0(c)}/${enc(r.id)}/comments`).catch(() => ({ items: [] })),
      api.get(`${api0(c)}/${enc(r.id)}/history`).catch(() => null),
      kind ? lookupLists(api, c, kind) : {},
    ]);
    const fields =
      kind && editable ? kind.fields.map((f) => toFormField(f, lists, r.data[f.name])) : [];
    const revs = hist ? (inst ? hist.items : hist.revisions) || [] : [];
    return shell(
      ctx,
      label(r.kind),
      html`${pageHeader(label(r.kind), {
          sub: html`${statusBadge(r.status)} version ${r.version}`,
          actions: html`<a class="btn btn-quiet" href="${href(c, "", { kind: r.kind })}"
            >All ${label(r.kind)}</a
          >`,
        })}
        <dl class="kv">
          ${Object.entries(r.data).map(
            ([k, v]) =>
              html`<div>
                <dt>${label(k.replace(/_minor$/, ""))}</dt>
                <dd>
                  ${k.endsWith("_minor") && typeof v === "number" ? money(v, c?.currency) : cell(v)}
                </dd>
              </div>`,
          )}
        </dl>
        ${next.length
          ? html`<section class="panel">
              <h2>Next step</h2>
              <form id="rec-tr" class="stack" novalidate>
                ${field({
                  id: "to",
                  name: "to_status",
                  label: "Move to",
                  required: true,
                  options: next.map((s) => ({ value: s, label: label(s) })),
                })}
                ${field({
                  id: "why",
                  name: "reason",
                  label: "Reason",
                  hint: kind.reason_required.length
                    ? `Required for ${kind.reason_required.map(label).join(", ")}.`
                    : "Optional.",
                })}
                ${kind.different_person.length
                  ? html`<p class="hint">
                      ${kind.different_person.map(label).join(", ")} must be done by someone other
                      than the person who created it.
                    </p>`
                  : ""}
                <div class="actions">
                  <button class="btn btn-primary" type="submit">Move</button>
                </div>
              </form>
            </section>`
          : ""}
        ${fields.length
          ? html`<section class="panel">
              <h2>Edit</h2>
              <form id="rec-ed" class="stack" novalidate>
                ${formFields("re", fields, c?.currency)}${field({
                  id: "edwhy",
                  name: "__reason",
                  label: "Why are you changing it?",
                })}
                <div class="actions"><button class="btn" type="submit">Save changes</button></div>
              </form>
            </section>`
          : ""}
        ${inst
          ? ""
          : html`<section class="panel">
              <h2>Comments</h2>
              ${comments.items.length
                ? html`<ul class="plain">
                    ${comments.items.map(
                      (x) =>
                        html`<li>
                          ${x.body} <span class="muted">${dateTime(x.created_at)}</span>
                        </li>`,
                    )}
                  </ul>`
                : html`<p class="table-empty">No comments.</p>`}
              <form id="rec-cm" class="stack" novalidate>
                ${field({ id: "cm", name: "body", label: "Add a comment", required: true })}
                <div class="actions"><button class="btn" type="submit">Comment</button></div>
              </form>
            </section>`}
        <section class="panel">
          <h2>History</h2>
          ${table({
            caption: "Versions",
            rows: revs,
            columns: [
              { label: "Version", num: true, rowHeader: true, key: "version" },
              { label: "Status", render: (x) => statusBadge(x.status) },
              { label: "Reason", key: "reason" },
              { label: "When", render: (x) => dateTime(x.changed_at) },
            ],
          })}
        </section>`,
      (root) => {
        const P = `${api0(c)}/${enc(r.id)}`;
        mountForm(
          root,
          "#rec-tr",
          [
            { name: "to_status", label: "Move to", required: true, type: "select" },
            { name: "reason", label: "Reason", type: "text" },
          ],
          c?.currency,
          async (b) => {
            await api.post(`${P}/transition`, b);
            toast("Moved.");
            ctx.refresh();
          },
        );
        if (fields.length) {
          const f2 = [...fields, { name: "__reason", label: "Why", type: "text" }];
          mountForm(root, "#rec-ed", f2, c?.currency, async (b) => {
            const reason = b.__reason;
            delete b.__reason;
            await api.put(P, { changes: b, reason });
            toast("Saved.");
            ctx.refresh();
          });
        }
        mountForm(
          root,
          "#rec-cm",
          [{ name: "body", label: "Comment", required: true, type: "text" }],
          c?.currency,
          async (b) => {
            await api.post(`${P}/comments`, b);
            toast("Comment added.");
            ctx.refresh();
          },
        );
      },
    );
  }
  return { list, create, detail };
}
export const company = screens("company"),
  institution = screens("inst");
