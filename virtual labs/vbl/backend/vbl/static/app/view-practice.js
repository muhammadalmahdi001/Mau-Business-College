// Batch 39: practice screens over routes that already existed: negotiation with a rule-based counterpart (FE-PRO-08), run replay and comparison
// (FE-SCN-03), difficulty level and recommendation (FE-SCN-04, the hint button itself lives on the run page), and the simulated world (FE-SCN-07).
// Nothing here decides a score or a rule: every figure, score and outcome is what the API returned. Scores shown are practice feedback only.
import { html, raw, esc } from "./html.js";
import { pageHeader, table, notice, statusBadge, badge, stat, field } from "./components.js";
import { onSubmit, toast, confirmAction } from "./dom.js";
import { dateTime, label, money, toMinor } from "./format.js";
import { companyHref } from "./layout.js";

const enc = encodeURIComponent;
const isStaff = (me) => me && me.role !== "student";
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

// ---- pure helpers (unit tested) ---------------------------------------------------------------------------------------
export const negoStatusText = (s) =>
  ({
    OPEN: "In progress",
    DEAL: "Deal agreed",
    WALKED_AWAY: "The other side walked away",
    ABANDONED: "You walked away",
  })[s] || label(s);

// Where the deal fell between the counterpart's opening offer and the limit it would never pass (only known once the negotiation is closed).
// 0 = no better than their opening offer, 100 = the best the counterpart would ever have accepted.
export function dealPosition(n) {
  if (
    !n ||
    n.deal_minor === null ||
    n.deal_minor === undefined ||
    n.counterpart_opening_minor === undefined ||
    n.counterpart_limit_minor === undefined
  )
    return null;
  const o = Number(n.counterpart_opening_minor),
    l = Number(n.counterpart_limit_minor),
    d = Number(n.deal_minor);
  if (!Number.isFinite(o) || !Number.isFinite(l) || o === l) return null;
  return Math.max(0, Math.min(100, Math.round(((d - o) / (l - o)) * 100)));
}

// Two runs of one scenario, stage by stage. Choice text comes from the template; a stage only one run reached shows a dash for the other.
export function compareRuns(a, b, tpl) {
  const defs = tpl?.data?.stages || [],
    byId = new Map(defs.map((s) => [s.id, s]));
  const order = defs.map((s) => s.id),
    idx = (id) => (order.includes(id) ? order.indexOf(id) : 999);
  const first = (r) => {
    const m = new Map();
    for (const h of r?.data?.history || []) if (!m.has(h.stage)) m.set(h.stage, h);
    return m;
  };
  const ma = first(a),
    mb = first(b);
  const ids = [...new Set([...ma.keys(), ...mb.keys()])].sort((x, y) => idx(x) - idx(y));
  const text = (sid, cid) =>
    (byId.get(sid)?.choices || []).find((c) => c.id === cid)?.text || cid || "";
  const rows = ids.map((sid) => {
    const x = ma.get(sid),
      y = mb.get(sid);
    return {
      stage: sid,
      title: byId.get(sid)?.title || sid,
      a: x ? text(sid, x.choice) : "",
      b: y ? text(sid, y.choice) : "",
      aLate: !!x?.late,
      bLate: !!y?.late,
      same: !!x && !!y && x.choice === y.choice,
    };
  });
  const diverge = rows.find((r) => !r.same);
  const sa = Number(a?.data?.score ?? 0),
    sb = Number(b?.data?.score ?? 0);
  return {
    rows,
    firstDifference: diverge ? diverge.title : null,
    scoreA: sa,
    scoreB: sb,
    difference: sa - sb,
    identical: !diverge && rows.length > 0,
  };
}

export const shareSeries = (items) =>
  (items || []).map((i) => ({ month: i.month, share: i.player_share_pct }));
export function shareTrend(series) {
  if (!series || series.length < 2) return "Not enough months yet to show a trend.";
  const f = series[0],
    l = series[series.length - 1],
    d = l.share - f.share;
  return d === 0
    ? `Your market share is unchanged at ${l.share}% since month ${f.month}.`
    : `Your market share is ${d > 0 ? "up" : "down"} ${Math.abs(d)} point${Math.abs(d) === 1 ? "" : "s"}, from ${f.share}% in month ${f.month} to ${l.share}% in month ${l.month}.`;
}
export const pctBp = (bp) =>
  bp === null || bp === undefined ? "" : (Number(bp) / 100).toFixed(2) + "%";
export const fxText = (cents) =>
  cents === null || cents === undefined ? "" : (Number(cents) / 100).toFixed(2);

// ---- negotiation (FE-PRO-08) ------------------------------------------------------------------------------------------
const NEGO_FIELDS = [
  {
    name: "side",
    label: "Who are you dealing with?",
    type: "select",
    required: true,
    options: [
      { value: "SUPPLIER", label: "A supplier (you are buying)" },
      { value: "CUSTOMER", label: "A customer (you are selling)" },
    ],
  },
  { name: "item", label: "Item", required: true },
  { name: "quantity", label: "Quantity", type: "number", required: true, min: 1 },
  {
    name: "list_minor",
    label: "List price per unit",
    type: "money",
    required: true,
    hint: "The price on the price list. The counterpart opens near it.",
  },
  {
    name: "seed",
    label: "Seed (optional)",
    type: "number",
    hint: "The same seed gives the same counterpart, so classmates can compare how they did.",
  },
];

export async function negotiations(ctx) {
  const { api, company: c } = ctx;
  const list = await api.get(`/companies/${enc(c.id)}/negotiations`, { limit: 100 });
  return {
    title: "Negotiations",
    company: c,
    tab: "negotiations",
    body: html`${pageHeader("Negotiations", {
        sub: "Practise bargaining over a price with a seeded counterpart. It follows fixed rules; no model is involved and it never sees your limit.",
      })}
      <section class="panel" aria-labelledby="h-ng">
        <h2 id="h-ng">Your negotiations</h2>
        ${table({
          caption: "Negotiations",
          rows: list.items || [],
          emptyText: "No negotiation yet. Start one below.",
          columns: [
            {
              label: "Item",
              rowHeader: true,
              render: (n) =>
                html`<a href="${companyHref(c.id, "/negotiations/" + enc(n.id))}">${n.item}</a>`,
            },
            { label: "You are", render: (n) => (n.side === "SUPPLIER" ? "Buying" : "Selling") },
            {
              label: "Status",
              render: (n) =>
                statusBadge(n.status === "DEAL" ? "DONE" : n.status === "OPEN" ? "OPEN" : "CLOSED"),
            },
            { label: "Rounds used", num: true, key: "rounds_used" },
            {
              label: "Their position",
              num: true,
              render: (n) => money(n.counterpart_position_minor, c.currency),
            },
            {
              label: "Deal per unit",
              num: true,
              render: (n) => (n.deal_minor === null ? "" : money(n.deal_minor, c.currency)),
            },
            { label: "Practice score", num: true, render: (n) => n.score ?? "" },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-nn">
        <h2 id="h-nn">Start a negotiation</h2>
        <form id="nego-new" class="stack" novalidate>
          ${NEGO_FIELDS.map((f) =>
            field({
              id: "ng-" + f.name,
              name: f.name,
              label: f.label,
              required: !!f.required,
              hint: f.hint,
              type: f.type === "number" ? "number" : "text",
              options: f.options,
              attrs:
                f.type === "number"
                  ? ' inputmode="numeric" step="1"'
                  : f.type === "money"
                    ? ' inputmode="decimal"'
                    : "",
            }),
          )}
          <div class="actions"><button class="btn btn-primary" type="submit">Start</button></div>
        </form>
      </section>`,
    mount(root) {
      onSubmit(root, "#nego-new", async (d) => {
        const body = { side: d.side, item: (d.item || "").trim() };
        if (!body.item) throw new Error("Item: enter a value.");
        if (!/^\d+$/.test((d.quantity || "").trim()) || Number(d.quantity) < 1)
          throw new Error("Quantity: enter a whole number above zero.");
        body.quantity = Number(d.quantity);
        const m = toMinor((d.list_minor || "").trim(), c.currency);
        if (m === null || m < 100)
          throw new Error("List price per unit: enter an amount such as 1,000.00.");
        body.list_minor = m;
        if ((d.seed || "").trim()) {
          if (!/^\d+$/.test(d.seed.trim())) throw new Error("Seed: enter a whole number.");
          body.seed = Number(d.seed);
        }
        const n = await api.post(`/companies/${enc(c.id)}/negotiations`, body);
        ctx.nav(companyHref(c.id, "/negotiations/" + enc(n.id)));
      });
    },
  };
}

export async function negotiation(ctx) {
  const { api, company: c, params } = ctx;
  const n = await api.get(`/negotiations/${enc(params.nid)}`);
  const open = n.status === "OPEN",
    pos = dealPosition(n),
    buying = n.side === "SUPPLIER";
  return {
    title: `Negotiation: ${n.item}`,
    company: c,
    tab: "negotiations",
    body: html`${pageHeader(`Negotiation: ${n.item}`, {
        sub: `${buying ? "You are buying from a supplier" : "You are selling to a customer"} · ${n.quantity} unit${n.quantity === 1 ? "" : "s"} · list price ${money(n.list_minor, c.currency)}`,
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/negotiations")}"
          >All negotiations</a
        >`,
      })}
      <div id="nego-msg" aria-live="polite"></div>
      <section class="panel" aria-labelledby="h-st">
        <h2 id="h-st">Where it stands</h2>
        <dl class="stats">
          ${stat("Status", negoStatusText(n.status))}${stat(
            buying ? "Their price per unit" : "Their offer per unit",
            money(n.counterpart_position_minor, c.currency),
          )}${stat("Rounds left", n.rounds_left)}${n.deal_minor !== null
            ? stat(
                "Deal per unit",
                money(n.deal_minor, c.currency),
                `Total ${money(n.total_minor, c.currency)}`,
              )
            : ""}${n.score !== null
            ? stat("Practice score", n.score, "Out of 100. Feedback only: it is not an assessment.")
            : ""}
        </dl>
        ${!open && n.counterpart_limit_minor !== undefined
          ? html`<p>
              The counterpart opened at ${money(n.counterpart_opening_minor, c.currency)} and would
              never have gone beyond ${money(n.counterpart_limit_minor, c.currency)} per
              unit.${pos === null
                ? ""
                : html` Your deal was ${pos}% of the way from their opening offer to that limit.`}
            </p>`
          : ""}
        <p class="hint">
          ${n.method === "rule-based, no model"
            ? "The counterpart follows fixed rules (no model). "
            : ""}Its
          limit stays hidden until the negotiation is over.
        </p>
      </section>
      ${open
        ? html`<section class="panel" aria-labelledby="h-of">
            <h2 id="h-of">Your next offer</h2>
            <form id="nego-offer" class="stack" novalidate>
              ${field({
                id: "of-price",
                name: "price",
                label: `Your price per unit (${c.currency})`,
                required: true,
                attrs: ' inputmode="decimal"',
                hint: buying
                  ? "A lower price is better for you, but an offer far below their limit may end the talks."
                  : "A higher price is better for you, but an offer far above what they would pay may end the talks.",
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">Make this offer</button>${btn(
                  "Walk away",
                  "abandon",
                )}
              </div>
            </form>
          </section>`
        : ""}
      <section class="panel" aria-labelledby="h-rd">
        <h2 id="h-rd">Rounds</h2>
        ${table({
          caption: "Rounds of this negotiation",
          rows: n.history || [],
          emptyText: "No offer yet. Make the first one above.",
          columns: [
            { label: "Round", rowHeader: true, num: true, key: "round_no" },
            { label: "You offered", num: true, render: (r) => money(r.student_minor, c.currency) },
            { label: "They said", key: "reply" },
            {
              label: "Their position",
              num: true,
              render: (r) => money(r.counter_minor, c.currency),
            },
            { label: "Outcome", render: (r) => badge(r.outcome) },
          ],
        })}
      </section>`,
    mount(root) {
      onSubmit(root, "#nego-offer", async (d) => {
        const m = toMinor((d.price || "").trim(), c.currency);
        if (m === null || m < 1)
          throw new Error(`Your price per unit: enter an amount such as 950.00 in ${c.currency}.`);
        const r = await api.post(`/negotiations/${enc(params.nid)}/offer`, { price_minor: m });
        toast(
          r.outcome === "DEAL"
            ? "Deal agreed."
            : r.outcome === "COUNTER"
              ? "They made a counter-offer."
              : negoStatusText(r.status),
        );
        ctx.refresh();
      });
      root.addEventListener("click", async (ev) => {
        if (!ev.target.closest('[data-act="abandon"]')) return;
        if (
          !(await confirmAction("Walk away from this negotiation? It cannot be reopened.", {
            confirmText: "Walk away",
          }))
        )
          return;
        try {
          await api.post(`/negotiations/${enc(params.nid)}/abandon`, {});
          toast("You walked away.");
          ctx.refresh();
        } catch (e) {
          toast(e.detail || e.message, "error");
        }
      });
    },
  };
}

// ---- replay and comparison (FE-SCN-03) --------------------------------------------------------------------------------
export async function replay(ctx) {
  const { api, me, params, query } = ctx;
  const [run, rp, tpls, runs, users] = await Promise.all([
    api.get(`/scenarios/runs/${enc(params.id)}`),
    api.get(`/scenarios/runs/${enc(params.id)}/replay`),
    api.get("/scenarios/templates", { limit: 100 }),
    api.get("/scenarios/runs", { limit: 100 }).catch(() => ({ items: [] })),
    isStaff(me) ? api.get("/users", { limit: 200 }).catch(() => null) : Promise.resolve(null),
  ]);
  const tpl = (tpls.items || []).find((t) => t.id === run.data.template);
  const names = new Map(((users && users.items) || []).map((u) => [u.id, u.name || u.email]));
  const who = (r) =>
    isStaff(me)
      ? names.get(r.data.student) || `student ${String(r.data.student).slice(0, 6)}`
      : "you";
  const titles = new Map((tpl?.data?.stages || []).map((s) => [s.id, s.title || s.id]));
  const others = (runs.items || []).filter(
    (r) => r.id !== run.id && r.data.template === run.data.template,
  );
  let other = null,
    wrong = false;
  if (query.with) {
    other = others.find((r) => r.id === query.with) || null;
    if (!other) {
      const o = await api.get(`/scenarios/runs/${enc(query.with)}`).catch(() => null);
      if (o && o.data.template === run.data.template) other = o;
      else wrong = true;
    }
  }
  const cmp = other ? compareRuns(run, other, tpl) : null;
  const vars = Object.entries(rp.variables || {});
  return {
    title: "Replay a run",
    nav: "scenarios",
    body: html`${pageHeader("Replay a run", {
        sub: `${tpl?.data?.title || "Scenario"} · ${who(run)} · ${dateTime(run.created_at)}`,
        actions: html`<a class="btn btn-quiet" href="#/runs/${enc(run.id)}">Back to the run</a
          >${isStaff(me)
            ? html`<a class="btn btn-quiet" href="#/students/${enc(run.data.student)}/difficulty"
                >Student's difficulty level</a
              >`
            : ""}`,
      })}
      <section class="panel" aria-labelledby="h-rp">
        <h2 id="h-rp">Replay from the seed</h2>
        ${rp.consistent
          ? notice(
              "success",
              "A fresh replay from the seed and the recorded choices gives the same path and score as the stored run.",
            )
          : notice(
              "error",
              "The stored run does not match a fresh replay from its seed and recorded choices. Its stored state was altered. Tell your administrator.",
            )}
        <dl class="stats">
          ${stat("Seed", run.data.seed ?? "")}${stat("Replayed score", rp.score)}${stat(
            "Stored score",
            run.data.score,
          )}${stat("Status", label(run.status))}
        </dl>
        <h3>Path replayed</h3>
        ${(rp.path || []).length
          ? html`<ol>
              ${rp.path.map((p) => html`<li>${titles.get(p) || p}</li>`)}
            </ol>`
          : html`<p class="table-empty">No stages yet.</p>`}
        ${vars.length
          ? html`<h3>Situation at the end of the replay</h3>
              <dl class="kv">
                ${vars.map(
                  ([k, v]) =>
                    html`<div>
                      <dt>${label(k)}</dt>
                      <dd>${String(v)}</dd>
                    </div>`,
                )}
              </dl>`
          : ""}
      </section>
      <section class="panel" aria-labelledby="h-cm">
        <h2 id="h-cm">Compare with another run of this scenario</h2>
        ${others.length
          ? html`<form
              class="inline-form"
              data-nav="#/runs/${enc(run.id)}/replay"
              aria-label="Choose a run to compare"
            >
              ${field({
                id: "cmp-with",
                name: "with",
                label: "Other run",
                required: true,
                options: others.map((r) => ({
                  value: r.id,
                  label: `${who(r)} · ${dateTime(r.created_at)} · ${label(r.status)} · score ${r.data.score}`,
                })),
                value: other ? other.id : "",
              })}<button class="btn" type="submit">Compare</button>
            </form>`
          : html`<p class="table-empty">
              There is no other run of this scenario that you can open.
            </p>`}
        ${wrong
          ? notice(
              "error",
              "That run belongs to a different scenario or cannot be opened. Compare runs of the same scenario.",
            )
          : ""}
        ${cmp
          ? html`<p>
                ${cmp.identical
                  ? "Both runs made the same choice at every stage."
                  : cmp.firstDifference
                    ? `The runs first differ at "${cmp.firstDifference}".`
                    : "Neither run has made a choice yet."}
                Score: ${cmp.scoreA} against ${cmp.scoreB}
                (${cmp.difference > 0 ? "+" : ""}${cmp.difference}).
              </p>
              ${table({
                caption: "Choices side by side",
                rows: cmp.rows,
                emptyText: "No choices to compare yet.",
                columns: [
                  { label: "Stage", rowHeader: true, key: "title" },
                  {
                    label: `This run (${who(run)})`,
                    render: (r) => (r.a ? html`${r.a}${r.aLate ? " (late)" : ""}` : "\u2013"),
                  },
                  {
                    label: `Other run (${who(other)})`,
                    render: (r) => (r.b ? html`${r.b}${r.bLate ? " (late)" : ""}` : "\u2013"),
                  },
                  { label: "Same?", render: (r) => (r.same ? "Same" : "Different") },
                ],
              })}`
          : ""}
      </section>`,
  };
}

// ---- difficulty level and recommendation (FE-SCN-04) ------------------------------------------------------------------
const LEVELS = [
  { value: "EASY", label: "Easy" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HARD", label: "Hard" },
];
export async function difficulty(ctx) {
  const { api, me, params } = ctx;
  const [prof, rec] = await Promise.all([
    api.get(`/coach/students/${enc(params.sid)}/difficulty`),
    api.get(`/coach/students/${enc(params.sid)}/difficulty/recommendation`),
  ]);
  const staff = isStaff(me);
  return {
    title: "Difficulty level",
    nav: "scenarios",
    body: html`${pageHeader("Difficulty level", {
        sub: staff
          ? "The level recorded for this student and what recent results suggest. The suggestion comes from fixed rules; a trainer decides."
          : "The level your trainer has set for you and what your recent results suggest.",
        actions: html`<a class="btn btn-quiet" href="#/scenarios">Scenarios</a>`,
      })}
      <section class="panel" aria-labelledby="h-lv">
        <h2 id="h-lv">Recorded level</h2>
        <dl class="stats">
          ${stat("Level", label(prof.level))}${stat(
            "Why",
            prof.reason === "default"
              ? "No level has been set yet, so Medium is used."
              : prof.reason,
          )}${stat("Last changed", prof.updated_at ? dateTime(prof.updated_at) : "never")}
        </dl>
      </section>
      <section class="panel" aria-labelledby="h-rc">
        <h2 id="h-rc">What recent results suggest</h2>
        <p>
          ${rec.change === "HOLD"
            ? html`Stay at <strong>${label(rec.current)}</strong>.`
            : html`Move from <strong>${label(rec.current)}</strong> to
                <strong>${label(rec.recommended)}</strong> (${label(rec.change)}).`}
        </p>
        ${(rec.reasons || []).length
          ? html`<ul>
              ${rec.reasons.map((x) => html`<li>${x}</li>`)}
            </ul>`
          : ""}
        <dl class="stats">
          ${stat(
            "Average result",
            rec.average_percent === null ? "none yet" : rec.average_percent + "%",
          )}${stat("Scored results used", (rec.results || []).length)}${stat(
            "Hints used",
            rec.hints_used,
          )}${stat("Suggested world severity", label(rec.suggested_world_severity))}
        </dl>
        <p class="hint">${rec.note}</p>
      </section>
      ${staff
        ? html`<section class="panel" aria-labelledby="h-set">
            <h2 id="h-set">Record a level</h2>
            <form id="lvl" class="stack" novalidate>
              ${field({
                id: "lv-level",
                name: "level",
                label: "Level",
                required: true,
                options: LEVELS,
                value: prof.level,
              })}${field({
                id: "lv-reason",
                name: "reason",
                label: "Reason",
                required: true,
                hint: "Kept with the record so the student and other staff can see why.",
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">Save level</button>
              </div>
            </form>
          </section>`
        : ""}`,
    mount(root) {
      onSubmit(root, "#lvl", async (d) => {
        if (!(d.reason || "").trim()) throw new Error("Reason: enter a value.");
        await api.put(`/coach/students/${enc(params.sid)}/difficulty`, {
          level: d.level,
          reason: d.reason.trim(),
        });
        toast("Level saved.");
        ctx.refresh();
      });
    },
  };
}

// ---- the simulated world (FE-SCN-07) ----------------------------------------------------------------------------------
const SEVERITY = [
  { value: "CALM", label: "Calm" },
  { value: "NORMAL", label: "Normal" },
  { value: "HARSH", label: "Harsh" },
];
const CRISIS_KEYS = [
  ["SUPPLIER_FAILURE", "A key supplier cannot deliver"],
  ["CASH_SQUEEZE", "Customers are paying late and cash is tight"],
  ["DATA_BREACH", "A staff mailbox has been compromised"],
  ["PRODUCT_RECALL", "A product batch has a quality defect"],
  ["KEY_STAFF_EXIT", "A key manager resigns"],
  ["WAREHOUSE_LOSS", "Fire damages the stock room"],
  ["STAFF_DISPUTE", "Staff threaten to stop work over pay"],
  ["REGULATOR_INSPECTION", "A tax and labour inspection notice arrives"],
  ["CURRENCY_SHOCK", "The shilling weakens sharply"],
];

export async function worlds(ctx) {
  const { api, me, company: c } = ctx;
  const list = await api.get(`/sim/${enc(c.id)}/worlds`, { limit: 100 });
  return {
    title: "Simulated world",
    company: c,
    tab: "world",
    body: html`${pageHeader("Simulated world", {
        sub: "A made-up economy, market, rivals, news and crises around this company. The same seed always gives the same world; every figure is simulated.",
      })}
      <section class="panel" aria-labelledby="h-wl">
        <h2 id="h-wl">Worlds</h2>
        ${table({
          caption: "Simulated worlds",
          rows: list.items || [],
          emptyText: isStaff(me)
            ? "No world yet. Start one below."
            : "Your trainer has not started a world for this company yet.",
          columns: [
            {
              label: "Name",
              rowHeader: true,
              render: (w) =>
                html`<a href="${companyHref(c.id, "/world/" + enc(w.id))}">${w.name}</a>`,
            },
            { label: "Month", num: true, key: "month" },
            { label: "Severity", render: (w) => label(w.severity) },
            { label: "Status", render: (w) => statusBadge(w.status) },
          ],
        })}
      </section>
      ${isStaff(me)
        ? html`<section class="panel" aria-labelledby="h-nw">
            <h2 id="h-nw">Start a world</h2>
            <form id="world-new" class="stack" novalidate>
              ${field({ id: "w-name", name: "name", label: "Name", required: true })}${field({
                id: "w-sev",
                name: "severity",
                label: "How harsh is the economy?",
                options: SEVERITY,
                value: "NORMAL",
                required: true,
              })}${field({
                id: "w-seed",
                name: "seed",
                label: "Seed (optional)",
                type: "number",
                attrs: ' inputmode="numeric" step="1"',
                hint: "Leave blank for a random world. Only staff can see the seed.",
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">Start the world</button>
              </div>
            </form>
          </section>`
        : ""}`,
    mount(root) {
      onSubmit(root, "#world-new", async (d) => {
        const body = { name: (d.name || "").trim(), severity: d.severity || "NORMAL" };
        if (!body.name) throw new Error("Name: enter a value.");
        if ((d.seed || "").trim()) {
          if (!/^\d+$/.test(d.seed.trim())) throw new Error("Seed: enter a whole number.");
          body.seed = Number(d.seed);
        }
        const w = await api.post(`/sim/${enc(c.id)}/worlds`, body);
        ctx.nav(companyHref(c.id, "/world/" + enc(w.id)));
      });
    },
  };
}

export async function world(ctx) {
  const { api, me, company: c, params } = ctx,
    wid = enc(params.wid),
    staff = isStaff(me);
  const w = await api.get(`/sim/worlds/${wid}`);
  const get = (p, q) => api.get(`/sim/worlds/${wid}/${p}`, q).catch(() => ({ items: [] }));
  const [eco, mkt, comp, news, crises, rep] = await Promise.all([
    get("economy", { limit: 200 }),
    get("market", { limit: 200 }),
    get("competitors", { limit: 200 }),
    get("news", { limit: 20 }),
    get("crises", { limit: 100 }),
    api.get(`/sim/worlds/${wid}/report`).catch(() => null),
  ]);
  const last = (a) => (a.items || []).slice(-12);
  const compItems = comp.items || [],
    now = compItems[compItems.length - 1],
    series = shareSeries(compItems);
  const sectors = [...new Set(last(mkt).flatMap((m) => Object.keys(m.sectors || {})))].sort();
  const open = (crises.items || []).filter((x) => x.status === "OPEN"),
    done = (crises.items || []).filter((x) => x.status !== "OPEN");
  const active = w.status === "ACTIVE";
  return {
    title: w.name,
    company: c,
    tab: "world",
    body: html`${pageHeader(w.name, {
        sub: `Month ${w.month} · ${label(w.severity)} economy${staff && w.seed !== null ? ` · seed ${w.seed}` : ""}`,
        actions: html`${statusBadge(w.status)}
          <a class="btn btn-quiet" href="${companyHref(c.id, "/world")}">All worlds</a>`,
      })}
      <div id="world-msg" aria-live="polite"></div>
      ${rep
        ? html`<section class="panel" aria-labelledby="h-rep">
            <h2 id="h-rep">Summary</h2>
            <dl class="stats">
              ${stat("Economy", label(rep.regime))}${stat(
                "Your market share now",
                `${rep.player_share_pct.latest}%`,
                `Best ${rep.player_share_pct.best}%, worst ${rep.player_share_pct.worst}%`,
              )}${stat(
                "Crises",
                `${rep.crises.resolved} answered of ${rep.crises.opened}`,
                rep.crises.average_score === null
                  ? ""
                  : `Average practice score ${rep.crises.average_score}`,
              )}
            </dl>
            <p>${shareTrend(series)}</p>
            <p class="hint">${rep.note}</p>
          </section>`
        : ""}
      ${open.length
        ? html`<section class="panel" aria-labelledby="h-oc">
            <h2 id="h-oc">Crises waiting for your answer</h2>
            ${open.map(
              (x) =>
                html`<form class="stack crisis" data-crisis="${x.id}" novalidate>
                  <fieldset>
                    <legend>${x.title}</legend>
                    <p>${x.description}</p>
                    <p class="hint">
                      Answer by month ${x.answer_by_month}. The score appears after you answer.
                    </p>
                    ${x.options.map(
                      (o, i) =>
                        html`<span class="choice"
                          ><input
                            type="radio"
                            name="option"
                            id="cr-${x.id}-${i}"
                            value="${o.id}"
                          /><label for="cr-${x.id}-${i}">${o.text}</label></span
                        >`,
                    )}
                  </fieldset>
                  <div class="actions">
                    <button class="btn btn-primary" type="submit">Send this answer</button>
                  </div>
                </form>`,
            )}
          </section>`
        : ""}
      ${active
        ? html`<section class="panel" aria-labelledby="h-sn">
            <h2 id="h-sn">Your position in the market</h2>
            <p class="hint">
              Price, quality and marketing move your share of the market only; they do not change
              the rivals or the economy.
            </p>
            <form id="stance" class="inline-form" novalidate>
              ${field({
                id: "sn-price",
                name: "price_index",
                label: "Price index (50 to 200)",
                type: "number",
                value: w.stance.price_index,
                required: true,
                attrs: ' inputmode="numeric" min="50" max="200" step="1"',
              })}${field({
                id: "sn-q",
                name: "quality",
                label: "Quality (1 to 5)",
                type: "number",
                value: w.stance.quality,
                required: true,
                attrs: ' inputmode="numeric" min="1" max="5" step="1"',
              })}${field({
                id: "sn-m",
                name: "marketing",
                label: "Marketing (0 to 3)",
                type: "number",
                value: w.stance.marketing,
                required: true,
                attrs: ' inputmode="numeric" min="0" max="3" step="1"',
              })}<button class="btn" type="submit">Save position</button>
            </form>
          </section>`
        : ""}
      <section class="panel" aria-labelledby="h-nw">
        <h2 id="h-nw">News</h2>
        ${(news.items || []).length
          ? html`<ul class="plain">
                ${news.items.map(
                  (n) => html`<li><strong>Month ${n.month}.</strong> ${n.headline}</li>`,
                )}
              </ul>
              <p class="hint">Simulated headlines.</p>`
          : html`<p class="table-empty">
              No news yet.${staff ? " Move the world forward to generate some." : ""}
            </p>`}
      </section>
      <section class="panel" aria-labelledby="h-cp">
        <h2 id="h-cp">Rivals and market share${now ? ` (month ${now.month})` : ""}</h2>
        ${now
          ? table({
              caption: "Rivals this month",
              rows: [
                ...now.rivals,
                {
                  id: "YOU",
                  name: "Your company",
                  price: now.stance.price_index,
                  quality: now.stance.quality,
                  marketing: now.stance.marketing,
                  active: true,
                  share_pct: now.player_share_pct,
                },
              ],
              emptyText: "No rivals.",
              columns: [
                { label: "Company", rowHeader: true, key: "name" },
                { label: "Price index", num: true, key: "price" },
                { label: "Quality", num: true, key: "quality" },
                { label: "Marketing", num: true, key: "marketing" },
                { label: "Share", num: true, render: (r) => `${r.share_pct}%` },
                { label: "Trading", render: (r) => (r.active ? "Yes" : "Left the market") },
              ],
            })
          : html`<p class="table-empty">No data yet.</p>`}
        ${series.length > 1
          ? table({
              caption: "Your market share by month",
              rows: series.slice(-12),
              columns: [
                { label: "Month", rowHeader: true, num: true, key: "month" },
                { label: "Your share", num: true, render: (s) => `${s.share}%` },
              ],
            })
          : ""}
      </section>
      <section class="panel" aria-labelledby="h-ec">
        <h2 id="h-ec">Economy by month</h2>
        ${table({
          caption: "Economy by month (latest twelve)",
          rows: last(eco),
          emptyText: "No data yet.",
          columns: [
            { label: "Month", rowHeader: true, num: true, key: "month" },
            { label: "Regime", render: (e) => label(e.regime) },
            { label: "GDP growth", num: true, render: (e) => pctBp(e.gdp_bp) },
            { label: "Inflation", num: true, render: (e) => pctBp(e.inflation_bp) },
            { label: "Policy rate", num: true, render: (e) => pctBp(e.policy_rate_bp) },
            { label: "Exchange rate", num: true, render: (e) => fxText(e.fx_cents) },
            { label: "Fuel index", num: true, key: "fuel_index" },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-mk">
        <h2 id="h-mk">Demand by sector</h2>
        ${table({
          caption: "Demand index by sector (latest twelve months)",
          rows: last(mkt),
          emptyText: "No data yet.",
          columns: [
            { label: "Month", rowHeader: true, num: true, key: "month" },
            ...sectors.map((s) => ({
              label: label(s),
              num: true,
              render: (m) => (m.sectors[s] ? `${m.sectors[s].demand}` : ""),
            })),
          ],
        })}
        <p class="hint">
          100 is normal demand. Prices are in the same table on the API; this page shows demand.
        </p>
      </section>
      ${done.length
        ? html`<section class="panel" aria-labelledby="h-dc">
            <h2 id="h-dc">Crises already answered or expired</h2>
            ${table({
              caption: "Earlier crises",
              rows: done,
              columns: [
                { label: "Crisis", rowHeader: true, key: "title" },
                { label: "Month", num: true, key: "month" },
                { label: "Status", render: (x) => statusBadge(x.status) },
                {
                  label: "Your answer",
                  render: (x) => x.options.find((o) => o.id === x.choice)?.text || "No answer",
                },
                { label: "Practice score", num: true, render: (x) => x.score ?? "" },
                {
                  label: "What happened",
                  render: (x) => x.options.find((o) => o.id === x.choice)?.outcome || "",
                },
              ],
            })}
            <p class="hint">Crisis scores are practice feedback, not assessment decisions.</p>
          </section>`
        : ""}
      ${staff && active
        ? html`<section class="panel" aria-labelledby="h-st2">
            <h2 id="h-st2">Trainer controls</h2>
            <form id="advance" class="inline-form" novalidate>
              ${field({
                id: "ad-m",
                name: "months",
                label: "Move forward (months, 1 to 12)",
                type: "number",
                value: 1,
                required: true,
                attrs: ' inputmode="numeric" min="1" max="12" step="1"',
              })}<button class="btn" type="submit">Move forward</button>
            </form>
            <form id="crisis" class="inline-form" novalidate>
              ${field({
                id: "cr-key",
                name: "key",
                label: "Set a crisis off now",
                required: true,
                options: CRISIS_KEYS.map(([value, text]) => ({ value, label: text })),
              })}<button class="btn" type="submit">Set it off</button>
            </form>
            <div class="actions">
              ${btn("Check the world against its seed", "verify")}${btn(
                "Close this world",
                "close",
              )}
            </div>
          </section>`
        : ""}`,
    mount(root) {
      const fail = (e) => toast(e.detail || e.message, "error");
      for (const f of root.querySelectorAll("form[data-crisis]"))
        f.addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const o = f.querySelector('input[name="option"]:checked');
          if (!o) {
            toast("Choose one answer first.", "error");
            return;
          }
          try {
            const r = await api.post(`/sim/crises/${enc(f.dataset.crisis)}/respond`, {
              option_id: o.value,
            });
            toast(`Answer recorded. Practice score ${r.score}.`);
            ctx.refresh();
          } catch (e) {
            fail(e);
          }
        });
      onSubmit(root, "#stance", async (d) => {
        const body = {};
        for (const k of ["price_index", "quality", "marketing"]) {
          if (!/^\d+$/.test((d[k] || "").trim()))
            throw new Error("Price, quality and marketing must be whole numbers.");
          body[k] = Number(d[k]);
        }
        const r = await api.put(`/sim/worlds/${wid}/stance`, body);
        toast(`Position saved. Your share is now ${r.shares.PLAYER}%.`);
        ctx.refresh();
      });
      onSubmit(root, "#advance", async (d) => {
        if (!/^\d+$/.test((d.months || "").trim()))
          throw new Error("Months must be a whole number from 1 to 12.");
        const r = await api.post(`/sim/worlds/${wid}/advance`, { months: Number(d.months) });
        toast(
          `Now month ${r.month}${(r.crises_opened || []).length ? `; ${r.crises_opened.length} crisis opened` : ""}.`,
        );
        ctx.refresh();
      });
      onSubmit(root, "#crisis", async (d) => {
        await api.post(`/sim/worlds/${wid}/crises`, { key: d.key });
        toast("Crisis set off.");
        ctx.refresh();
      });
      root.addEventListener("click", async (ev) => {
        const b = ev.target.closest("[data-act]");
        if (!b) return;
        try {
          if (b.dataset.act === "verify") {
            const r = await api.get(`/sim/worlds/${wid}/verify`);
            root.querySelector("#world-msg").innerHTML = (
              r.ok
                ? notice("success", "The stored world matches a fresh replay from its seed.")
                : notice("error", "The stored world does not match a replay from its seed.")
            ).toString();
          }
          if (b.dataset.act === "close") {
            if (
              !(await confirmAction("Close this world? Nothing can be changed afterwards.", {
                confirmText: "Close the world",
              }))
            )
              return;
            await api.post(`/sim/worlds/${wid}/close`, {});
            toast("World closed.");
            ctx.refresh();
          }
        } catch (e) {
          fail(e);
        }
      });
    },
  };
}
