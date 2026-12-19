// Batch 37: management accounting (FE-BUD-03). Two screens:
//   /c/:cid/management        figures taken from the ledger: cost behaviour, contribution, break-even, margins, product profitability
//   /c/:cid/management/tools  what-if calculators: cost allocation, ABC, relevant costs, make or buy, pricing, capacity, departments
// Routes are in api/routes_mgmt_audit.py. The parsers below are pure (text in, request body out) so the Node tests can check them.
import { html } from "./html.js";
import { pageHeader, table, notice, stat, amount, field, dateRange } from "./components.js";
import { toast } from "./dom.js";
import { label, money, toMinor, pct, yearStart, yearEnd, isIsoDate, date } from "./format.js";
import { companyHref } from "./layout.js";
import { panelForm, mountForm } from "./forms.js";
import { moneyProblem } from "./inputs.js";

const enc = encodeURIComponent;
const base = (c) => `/companies/${enc(c.id)}`;
const SEP = "[,;:\\t]";
const NUM = "(\\d[\\d,]*(?:\\.\\d+)?)";

function minorOf(text, currency, where) {
  const clean = String(text).replace(/,/g, "");
  const p = moneyProblem(clean, currency);
  if (p) throw new Error(`${where}: ${p}`);
  return toMinor(clean, currency);
}
function lines(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((l, i) => [i + 1, l.trim()])
    .filter(([, l]) => l);
}
function positive(text, where) {
  const n = Number(String(text).replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${where}: enter a number above zero.`);
  return n;
}

// ---- parsers: one line per item ----------------------------------------------------------------------------------------------------
// "Machine hours A, 300"  -> {key, weight}
export function parseBases(text) {
  const out = [];
  for (const [n, l] of lines(text)) {
    const m = new RegExp(`^(.+?)\\s*${SEP}\\s*${NUM}$`).exec(l);
    if (!m)
      throw new Error(`Line ${n}: write a name, a comma and a weight, for example Machine A, 300`);
    out.push({ key: m[1].trim(), weight: positive(m[2], `Line ${n}`) });
  }
  if (!out.length) throw new Error("Enter at least one base.");
  return out;
}
// "Setups, 90,000.00" -> {name, cost_minor}
export function parsePools(text, currency = "KES") {
  const out = [];
  for (const [n, l] of lines(text)) {
    const m = new RegExp(`^(.+?)\\s*${SEP}\\s*${NUM}$`).exec(l);
    if (!m)
      throw new Error(
        `Line ${n}: write a pool name, a comma and its cost, for example Setups, 90,000.00`,
      );
    out.push({ name: m[1].trim(), cost_minor: minorOf(m[2], currency, `Line ${n}`) });
  }
  if (!out.length) throw new Error("Enter at least one cost pool.");
  return out;
}
// "Product X: Setups=1, Inspections=2" -> {key, drivers:{Setups:1, Inspections:2}}
export function parseObjects(text) {
  const out = [];
  for (const [n, l] of lines(text)) {
    const i = l.indexOf(":");
    if (i < 1)
      throw new Error(
        `Line ${n}: write the product, a colon, then pool=quantity pairs, for example Product X: Setups=1, Inspections=2`,
      );
    const drivers = {};
    for (const part of l
      .slice(i + 1)
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)) {
      const m = /^(.+?)\s*=\s*(\d+(?:\.\d+)?)$/.exec(part);
      if (!m) throw new Error(`Line ${n}: "${part}" should look like Setups=2`);
      drivers[m[1].trim()] = Number(m[2]);
    }
    out.push({ key: l.slice(0, i).trim(), drivers });
  }
  if (!out.length) throw new Error("Enter at least one product or activity.");
  return out;
}
// "Direct material, 500.00, yes" -> {description, amount_minor, relevant}
export function parseRelevantCosts(text, currency = "KES") {
  const out = [];
  for (const [n, l] of lines(text)) {
    const m = new RegExp(
      `^(.+?)\\s*${SEP}\\s*${NUM}\\s*${SEP}\\s*(yes|no|y|n|true|false|relevant|irrelevant)$`,
      "i",
    ).exec(l);
    if (!m)
      throw new Error(
        `Line ${n}: write the cost, an amount and yes or no (relevant?), for example Direct material, 500.00, yes`,
      );
    out.push({
      description: m[1].trim(),
      amount_minor: minorOf(m[2], currency, `Line ${n}`),
      relevant: /^(yes|y|true|relevant)$/i.test(m[3]),
    });
  }
  if (!out.length) throw new Error("Enter at least one cost.");
  return out;
}
// "Chair, 500.00, 2, 40" -> {key, contribution_per_unit_minor, resource_per_unit, max_demand_units?}
export function parseProducts(text, currency = "KES") {
  const out = [];
  for (const [n, l] of lines(text)) {
    const m = new RegExp(
      `^(.+?)\\s*${SEP}\\s*${NUM}\\s*${SEP}\\s*(\\d+(?:\\.\\d+)?)(?:\\s*${SEP}\\s*(\\d+))?$`,
    ).exec(l);
    if (!m)
      throw new Error(
        `Line ${n}: write product, contribution per unit, resource per unit and (optional) most you can sell, for example Chair, 500.00, 2, 40`,
      );
    const p = {
      key: m[1].trim(),
      contribution_per_unit_minor: minorOf(m[2], currency, `Line ${n}`),
      resource_per_unit: positive(m[3], `Line ${n}`),
    };
    if (m[4] !== undefined) p.max_demand_units = parseInt(m[4], 10);
    out.push(p);
  }
  if (!out.length) throw new Error("Enter at least one product.");
  return out;
}
// "Sales, 1,200,000.00" with the company's department names -> {department_id: revenue_minor}
export function parseRevenues(text, departments, currency = "KES") {
  const byName = new Map(departments.map((d) => [String(d.name).toLowerCase(), d.id])),
    out = {};
  for (const [n, l] of lines(text)) {
    const m = new RegExp(`^(.+?)\\s*${SEP}\\s*${NUM}$`).exec(l);
    if (!m)
      throw new Error(
        `Line ${n}: write a department, a comma and its revenue, for example Sales, 1,200,000.00`,
      );
    const id = byName.get(m[1].trim().toLowerCase());
    if (!id)
      throw new Error(
        `Line ${n}: there is no department called "${m[1].trim()}". Known: ${departments.map((d) => d.name).join(", ") || "none yet"}.`,
      );
    out[id] = minorOf(m[2], currency, `Line ${n}`);
  }
  if (!Object.keys(out).length) throw new Error("Enter at least one department.");
  return out;
}

// ---- results ---------------------------------------------------------------------------------------------------------------------------
const R = (v, d = 1) => pct(Number(v) * 100, d);
const num = (v) => (Number.isInteger(v) ? String(v) : Number(v).toFixed(2));
function dl(items) {
  return html`<dl class="stats">${items.map(([n, v]) => stat(n, v))}</dl>`;
}

// One tool = id, heading, form fields, how to build the request body, which route, and how to show the answer.
export function tools(departments = []) {
  return [
    {
      id: "t-alloc",
      title: "Allocate a shared cost",
      path: "allocate-cost",
      fields: [
        { name: "total", label: "Total cost to share", type: "money", required: true },
        {
          name: "bases",
          label: "Bases and weights",
          type: "textarea",
          required: true,
          hint: "One per line: name, weight. For example Machine A, 300",
        },
      ],
      body: (b, cur) => ({ total_cost_minor: b.total, bases: parseBases(b.bases) }),
      show: (r, cur) =>
        table({
          caption: "Allocation",
          rows: r.allocations,
          columns: [
            { label: "Base", key: "key", rowHeader: true },
            { label: "Weight", num: true, render: (x) => num(x.weight) },
            { label: "Share", num: true, render: (x) => amount(x.allocated_minor, cur) },
          ],
          foot: ["Total", "", amount(r.total_cost_minor, cur)],
        }),
    },
    {
      id: "t-abc",
      title: "Activity-based costing",
      path: "abc-costing",
      fields: [
        {
          name: "pools",
          label: "Cost pools",
          type: "textarea",
          required: true,
          hint: "One per line: pool name, cost. For example Setups, 90,000.00",
        },
        {
          name: "objects",
          label: "Products and the activity each uses",
          type: "textarea",
          required: true,
          hint: "One per line: Product X: Setups=1, Inspections=2",
        },
      ],
      body: (b, cur) => ({
        cost_pools: parsePools(b.pools, cur),
        cost_objects: parseObjects(b.objects),
      }),
      show: (r, cur) =>
        html`${table({
          caption: "Cost per product",
          rows: r.objects,
          columns: [
            { label: "Product", key: "key", rowHeader: true },
            {
              label: "Cost assigned",
              num: true,
              render: (x) => amount(x.allocated_cost_minor, cur),
            },
          ],
        })}
        ${table({
          caption: "Rate per activity unit",
          rows: r.pools,
          columns: [
            { label: "Pool", key: "name", rowHeader: true },
            { label: "Pool cost", num: true, render: (x) => amount(x.cost_minor, cur) },
            {
              label: "Rate per unit of activity",
              num: true,
              render: (x) =>
                x.rate_per_driver_unit == null
                  ? "not used"
                  : money(Math.round(x.rate_per_driver_unit), cur),
            },
          ],
        })}`,
    },
    {
      id: "t-rel",
      title: "Relevant costs",
      path: "relevant-costs",
      fields: [
        {
          name: "costs",
          label: "Costs",
          type: "textarea",
          required: true,
          hint: "One per line: cost, amount, yes or no (is it relevant?). For example Direct material, 500.00, yes",
        },
      ],
      body: (b, cur) => ({ costs: parseRelevantCosts(b.costs, cur) }),
      show: (r, cur) =>
        html`${dl([
          ["Relevant total", amount(r.total_relevant_minor, cur)],
          ["Ignored (sunk or unchanged)", amount(r.total_irrelevant_minor, cur)],
        ])}
        ${table({
          caption: "Relevant costs",
          rows: r.relevant,
          emptyText: "Nothing relevant.",
          columns: [
            { label: "Relevant cost", key: "description", rowHeader: true },
            { label: "Amount", num: true, render: (x) => amount(x.amount_minor, cur) },
          ],
        })}
        ${table({
          caption: "Ignored costs",
          rows: r.irrelevant,
          emptyText: "Nothing ignored.",
          columns: [
            { label: "Not relevant", key: "description", rowHeader: true },
            { label: "Amount", num: true, render: (x) => amount(x.amount_minor, cur) },
          ],
        })}`,
    },
    {
      id: "t-mob",
      title: "Make or buy",
      path: "make-or-buy",
      fields: [
        { name: "qty", label: "Units needed", type: "number", required: true, min: 1 },
        { name: "make", label: "Variable cost to make, per unit", type: "money", required: true },
        { name: "buy", label: "Price to buy, per unit", type: "money", required: true },
        { name: "fixed", label: "Fixed cost you would avoid by buying (optional)", type: "money" },
      ],
      body: (b) => ({
        qty: b.qty,
        make_variable_cost_per_unit_minor: b.make,
        buy_price_per_unit_minor: b.buy,
        ...(b.fixed !== undefined ? { avoidable_fixed_cost_minor: b.fixed } : {}),
      }),
      show: (r, cur) =>
        dl([
          ["Cost to make", amount(r.cost_to_make_minor, cur)],
          ["Cost to buy", amount(r.cost_to_buy_minor, cur)],
          ["Decision", label(r.decision)],
          ["Saving", amount(r.savings_minor, cur)],
        ]),
    },
    {
      id: "t-price",
      title: "Pricing",
      path: "pricing",
      fields: [
        { name: "cost", label: "Cost per unit", type: "money", required: true },
        {
          name: "method",
          label: "Method",
          type: "select",
          required: true,
          value: "COST_PLUS",
          options: [
            { value: "COST_PLUS", label: "Cost plus a mark-up" },
            { value: "TARGET_MARGIN", label: "Target margin on the price" },
          ],
        },
        {
          name: "percent",
          label: "Mark-up or margin, per cent",
          type: "decimal",
          required: true,
          hint: "25 means 25%. Margin must be below 100.",
        },
      ],
      body: (b) => {
        const bp = Math.round(Number(b.percent) * 100);
        return {
          cost_per_unit_minor: b.cost,
          method: b.method,
          ...(b.method === "COST_PLUS" ? { markup_bp: bp } : { target_margin_bp: bp }),
        };
      },
      show: (r, cur) =>
        dl([
          ["Selling price", amount(r.price_minor, cur)],
          ["Profit per unit", amount(r.profit_per_unit_minor, cur)],
          ["Margin on price", R(r.implied_margin_ratio)],
        ]),
    },
    {
      id: "t-cap",
      title: "Limited capacity: which product first",
      path: "capacity",
      fields: [
        {
          name: "capacity",
          label: "Scarce resource available (hours, kilograms...)",
          type: "decimal",
          required: true,
        },
        {
          name: "products",
          label: "Products",
          type: "textarea",
          required: true,
          hint: "One per line: product, contribution per unit, resource per unit, most you can sell (optional). For example Chair, 500.00, 2, 40",
        },
      ],
      body: (b, cur) => ({
        capacity_units: Number(b.capacity),
        products: parseProducts(b.products, cur),
      }),
      show: (r, cur) =>
        html`${table({
            caption: "Production plan",
            rows: r.plan,
            columns: [
              { label: "Product", key: "key", rowHeader: true },
              {
                label: "Contribution per resource unit",
                num: true,
                render: (x) => money(Math.round(x.contribution_per_resource_unit), cur),
              },
              { label: "Units to make", num: true, key: "units_produced" },
              { label: "Resource used", num: true, render: (x) => num(x.resource_used) },
              {
                label: "Contribution",
                num: true,
                render: (x) => amount(x.contribution_minor, cur),
              },
            ],
            foot: ["Total", "", "", "", amount(r.total_contribution_minor, cur)],
          })}
          <p class="hint">Resource left over: ${num(r.remaining_capacity)}.</p>`,
    },
    {
      id: "t-dept",
      title: "Department profitability",
      path: "department-profitability",
      fields: [
        {
          name: "revenues",
          label: "Revenue by department",
          type: "textarea",
          required: true,
          hint: departments.length
            ? "One per line: department, revenue. Cost comes from the payroll of that department's staff."
            : "This company has no departments yet.",
        },
      ],
      body: (b, cur) => ({ revenues: parseRevenues(b.revenues, departments, cur) }),
      show: (r, cur) =>
        table({
          caption: "Department profitability",
          rows: r.departments,
          columns: [
            { label: "Department", key: "name", rowHeader: true },
            { label: "Revenue", num: true, render: (x) => amount(x.revenue_minor, cur) },
            { label: "Staff cost", num: true, render: (x) => amount(x.cost_minor, cur) },
            { label: "Profit", num: true, render: (x) => amount(x.profit_minor, cur) },
            { label: "Margin", num: true, render: (x) => R(x.margin_ratio) },
          ],
        }),
    },
  ];
}

// Pure: turns a form's typed text into the request body for one tool. Money fields are already minor units (the form converts them).
export function toolBody(tool, data, currency) {
  const out = {};
  for (const f of tool.fields) {
    const v = data[f.name];
    if (v !== undefined) out[f.name] = v;
  }
  return tool.body(out, currency);
}

// ---- screens ---------------------------------------------------------------------------------------------------------------------------
export async function overview(ctx) {
  const { api, company: c, query } = ctx;
  const from = isIsoDate(query.from) ? query.from : yearStart(),
    to = isIsoDate(query.to) ? query.to : yearEnd();
  const P = `${base(c)}/management`,
    span = { from_date: from, to_date: to };
  // typed in the company's currency (for example 400.00); the route wants minor units
  const asMinor = (t) => {
    const x = String(t || "")
      .replace(/,/g, "")
      .trim();
    return x && !moneyProblem(x, c.currency) ? toMinor(x, c.currency) : null;
  };
  const price = asMinor(query.price),
    vc = asMinor(query.vc);
  const [classes, accounts, fixed, variable, contrib, margins, products, be] = await Promise.all([
    api.get(`${P}/classifications`).then((r) => r.items),
    api.listAll(`${base(c)}/accounts`),
    api.get(`${P}/fixed-costs`, span),
    api.get(`${P}/variable-costs`, span),
    api.get(`${P}/contribution`, span),
    api.get(`${P}/margins`, span),
    api.get(`${P}/product-profitability`, span),
    api
      .get(`${P}/break-even`, {
        ...span,
        ...(price !== null && vc !== null
          ? { selling_price_minor: price, variable_cost_per_unit_minor: vc }
          : {}),
      })
      .catch((e) => ({ error: e.detail || e.message })),
  ]);
  const expense = accounts.filter((a) => a.active && a.type === "EXPENSE");
  const mine = new Map(classes.map((x) => [x.code, x.classification]));
  const spec = {
    id: "f-classify",
    title: "Classify an expense account",
    fields: [
      {
        name: "account_code",
        label: "Account",
        type: "select",
        required: true,
        options: expense.map((a) => ({
          value: a.code,
          label: `${a.code} ${a.name}${mine.has(a.code) ? ` (now ${label(mine.get(a.code))})` : ""}`,
        })),
      },
      {
        name: "classification",
        label: "Behaves as",
        type: "select",
        required: true,
        value: "FIXED",
        options: [
          { value: "FIXED", label: "Fixed: does not change with sales" },
          { value: "VARIABLE", label: "Variable: rises and falls with sales" },
          { value: "MIXED", label: "Mixed: partly each" },
        ],
      },
    ],
  };
  const beBlock = be.error
    ? notice("info", be.error)
    : be.mode === "UNIT"
      ? dl([
          ["Fixed costs", amount(be.fixed_cost_minor, c.currency)],
          ["Contribution per unit", amount(be.contribution_per_unit_minor, c.currency)],
          ["Break-even units", String(be.break_even_units)],
          ["Break-even revenue", amount(be.break_even_revenue_minor, c.currency)],
        ])
      : dl([
          ["Fixed costs", amount(be.fixed_cost_minor, c.currency)],
          ["Contribution margin", R(be.contribution_margin_ratio)],
          ["Break-even revenue", amount(be.break_even_revenue_minor, c.currency)],
        ]);
  return {
    title: "Management accounting",
    company: c,
    tab: "management",
    body: html`${pageHeader("Management accounting", {
        sub: `${date(from)} to ${date(to)}. Every figure on this page comes from the ledger.`,
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/management/tools")}"
          >Calculators</a
        >`,
      })}
      ${dateRange({ action: companyHref(c.id, "/management"), from, to })}
      <section class="panel" aria-labelledby="h-beh">
        <h2 id="h-beh">Cost behaviour</h2>
        ${classes.length
          ? ""
          : notice(
              "info",
              "Nothing is classified yet. Mark each expense account fixed or variable below; the contribution and break-even figures are built from that.",
            )}
        ${table({
          caption: "Classified accounts",
          rows: classes,
          emptyText: "",
          columns: [
            { label: "Account", rowHeader: true, render: (x) => `${x.code} ${x.name}` },
            { label: "Behaves as", render: (x) => label(x.classification) },
          ],
        })}
        ${panelForm({
          id: spec.id,
          title: spec.title,
          fields: spec.fields,
          currency: c.currency,
          submitText: "Save classification",
          open: !classes.length,
        })}
      </section>
      <section class="panel" aria-labelledby="h-cm">
        <h2 id="h-cm">Costs and contribution</h2>
        ${dl([
          ["Revenue", amount(contrib.revenue_minor, c.currency)],
          ["Variable costs", amount(variable.variable_cost_minor, c.currency)],
          ["Contribution", amount(contrib.contribution_minor, c.currency)],
          ["Contribution margin", R(contrib.contribution_margin_ratio)],
          ["Fixed costs", amount(fixed.fixed_cost_minor, c.currency)],
          [
            "Other, not classified",
            amount(fixed.unclassified_or_other_minor - variable.variable_cost_minor, c.currency),
          ],
        ])}
      </section>
      <section class="panel" aria-labelledby="h-be">
        <h2 id="h-be">Break-even</h2>
        ${beBlock}
        <form
          class="inline-form"
          data-nav="${companyHref(c.id, "/management")}"
          aria-label="Break-even with a price"
        >
          <input type="hidden" name="from" value="${from}" /><input
            type="hidden"
            name="to"
            value="${to}"
          />
          ${field({
            id: "be-price",
            name: "price",
            label: `Selling price per unit (${c.currency})`,
            value: query.price || "",
            attrs: ' inputmode="decimal"',
            hint: "For a count of units, give a price and a unit variable cost.",
          })}
          ${field({
            id: "be-vc",
            name: "vc",
            label: `Variable cost per unit (${c.currency})`,
            value: query.vc || "",
            attrs: ' inputmode="decimal"',
          })}<button class="btn" type="submit">Work out units</button>
        </form>
      </section>
      <section class="panel" aria-labelledby="h-mg">
        <h2 id="h-mg">Margins</h2>
        ${dl([
          ["Gross profit", amount(margins.gross_profit_minor, c.currency)],
          ["Gross margin", R(margins.gross_margin_ratio)],
          ["Net profit", amount(margins.net_profit_minor, c.currency)],
          ["Net margin", R(margins.net_margin_ratio)],
        ])}
      </section>
      <section class="panel" aria-labelledby="h-pp">
        <h2 id="h-pp">Product profitability</h2>
        ${table({
          caption: "Product profitability",
          rows: products.products,
          emptyText: "No deliveries in this period.",
          columns: [
            { label: "Product", rowHeader: true, render: (x) => `${x.sku} ${x.name}` },
            { label: "Units", num: true, key: "qty" },
            { label: "Revenue", num: true, render: (x) => amount(x.revenue_minor, c.currency) },
            { label: "Cost", num: true, render: (x) => amount(x.cost_minor, c.currency) },
            { label: "Profit", num: true, render: (x) => amount(x.profit_minor, c.currency) },
            { label: "Margin", num: true, render: (x) => R(x.margin_ratio) },
          ],
        })}
      </section>`,
    mount(root) {
      mountForm(root, "#" + spec.id, spec.fields, c.currency, async (b) => {
        await api.put(`${P}/classifications`, b);
        toast("Classification saved.");
        ctx.refresh();
      });
    },
  };
}

export async function calculators(ctx) {
  const { api, company: c } = ctx;
  const org = await api.get(`${base(c)}/org`).catch(() => []),
    depts = Array.isArray(org) ? org : org?.items || [];
  const list = tools(depts);
  return {
    title: "Management accounting calculators",
    company: c,
    tab: "management",
    body: html`${pageHeader("Calculators", {
      sub: "What-if tools for the numbers you are working through. They show an answer; nothing is posted to the ledger.",
      actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/management")}"
        >Ledger figures</a
      >`,
    })}
    ${list.map(
      (t) =>
        html`${panelForm({
            id: t.id,
            title: t.title,
            fields: t.fields,
            currency: c.currency,
            submitText: "Work it out",
          })}
          <div id="${t.id}-out" class="panel" aria-live="polite" hidden></div>`,
    )}`,
    mount(root) {
      for (const t of list)
        mountForm(root, "#" + t.id, t.fields, c.currency, async (b) => {
          const r = await api.post(`${base(c)}/management/${t.path}`, toolBody(t, b, c.currency)),
            out = root.querySelector(`#${t.id}-out`);
          out.innerHTML = html`<h2>${t.title}: answer</h2>
            ${t.show(r, c.currency)}`.toString();
          out.hidden = false;
        });
    },
  };
}
