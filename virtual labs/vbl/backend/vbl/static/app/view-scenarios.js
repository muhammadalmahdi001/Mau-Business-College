// Batch 33: scenarios. List published templates, preview what a seed produces, start a run and play it stage by stage.
// Rules come from the server (stage order, scoring, deadlines). The page never decides a score; it only shows what the API returns.
import { html } from "./html.js";
import { pageHeader, table, notice, empty, statusBadge, badge, field, can } from "./components.js";
import { dateTime, label } from "./format.js";
import { onSubmit, toast } from "./dom.js";

const enc = encodeURIComponent;

// The run record is a register row: data.stage is the current stage id, data.history the choices made so far.
export function currentStage(template, run) {
  const stages = template?.data?.stages || [];
  return stages.find((s) => s.id === run?.data?.stage) || null;
}

// Only the stage's events whose condition holds for the run's variables. The server decides which events fire; this repeats the simple comparisons so the
// student sees the same text the run recorded. Unknown operators show nothing rather than guessing.
export function visibleEvents(stage, variables) {
  const ok = (w) => {
    if (!w) return true;
    const v = variables?.[w.var];
    switch (w.op) {
      case "EQ":
        return v === w.value;
      case "NE":
        return v !== w.value;
      case "GT":
        return v > w.value;
      case "GTE":
        return v >= w.value;
      case "LT":
        return v < w.value;
      case "LTE":
        return v <= w.value;
      default:
        return false;
    }
  };
  return (stage?.events || []).filter((e) => ok(e.when)).map((e) => e.text);
}

export async function scenarios(ctx) {
  const { api, me } = ctx;
  const [tpl, runs] = await Promise.all([
    api.get("/scenarios/templates", { limit: 100 }),
    api.get("/scenarios/runs", { limit: 100 }).catch(() => ({ items: [] })),
  ]);
  const published = (tpl.items || []).filter((t) => t.status === "PUBLISHED");
  const mine = runs.items || [];
  const staff = me.role !== "student";
  return {
    title: "Scenarios",
    nav: "scenarios",
    body: html`${pageHeader("Scenarios", {
        sub: "Practise workplace decisions. Each choice changes what happens next.",
        actions:
          me.role === "student"
            ? html`<a class="btn btn-quiet" href="#/students/${enc(me.user_id)}/difficulty"
                >My difficulty level</a
              >`
            : "",
      })}
      <section class="panel" aria-labelledby="h-tpl">
        <h2 id="h-tpl">Available scenarios</h2>
        ${table({
          caption: "Published scenarios",
          rows: published,
          emptyText:
            "No scenario is published yet. An administrator at your institution can import one from the library.",
          columns: [
            {
              label: "Scenario",
              rowHeader: true,
              render: (t) =>
                html`<a href="#/scenarios/${enc(t.id)}">${t.data.title || t.data.domain}</a>`,
            },
            { label: "Domain", render: (t) => t.data.domain || "" },
            { label: "Difficulty", render: (t) => badge(t.data.difficulty || "MEDIUM") },
            { label: "Stages", num: true, render: (t) => (t.data.stages || []).length },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-run">
        <h2 id="h-run">${staff ? "Runs" : "My runs"}</h2>
        ${table({
          caption: "Scenario runs",
          rows: mine,
          emptyText: "No runs yet. Open a scenario and press Start.",
          columns: [
            {
              label: "Started",
              rowHeader: true,
              render: (r) => html`<a href="#/runs/${enc(r.id)}">${dateTime(r.created_at)}</a>`,
            },
            { label: "Status", render: (r) => statusBadge(r.status) },
            { label: "Score", num: true, render: (r) => r.data?.score ?? "" },
            { label: "Choices made", num: true, render: (r) => (r.data?.history || []).length },
          ],
        })}
      </section>`,
  };
}

export async function scenario(ctx) {
  const { api, me, params, query } = ctx;
  const tpl = (await api.get("/scenarios/templates", { limit: 100 })).items.find(
    (t) => t.id === params.id,
  );
  if (!tpl) throw Object.assign(new Error("gone"), { status: 404 });
  const seed = /^-?\d+$/.test(query.seed || "") ? query.seed : "";
  const pv = seed
    ? await api.get(`/scenarios/templates/${enc(tpl.id)}/preview`, { seed }).catch(() => null)
    : null;
  const d = tpl.data;
  return {
    title: d.title || "Scenario",
    nav: "scenarios",
    body: html`${pageHeader(d.title || "Scenario", {
        sub: `${d.domain || ""} · ${label(d.difficulty || "")}`,
        actions: html`<a class="btn btn-quiet" href="#/scenarios">All scenarios</a>`,
      })}
      <section class="panel">
        <p>${d.description}</p>
        ${(d.evidence_requirements || []).length
          ? html`<h2>Evidence you will produce</h2>
              <ul>
                ${d.evidence_requirements.map((x) => html`<li>${x}</li>`)}
              </ul>`
          : ""}
        <p class="hint">
          ${(d.stages || []).length} stages. The same seed always gives the same starting situation,
          so classmates can compare decisions.
        </p>
      </section>
      <section class="panel" aria-labelledby="h-pv">
        <h2 id="h-pv">See a starting situation</h2>
        <form class="inline-form" data-nav="#/scenarios/${enc(tpl.id)}" aria-label="Preview a seed">
          ${field({
            id: "f-seed",
            name: "seed",
            label: "Seed",
            type: "number",
            value: seed,
            required: true,
            attrs: ' step="1" inputmode="numeric"',
          })}<button class="btn" type="submit">Preview</button>
        </form>
        ${pv
          ? html`<dl class="kv">
                ${Object.entries(pv.preview.variables || {}).map(
                  ([k, v]) =>
                    html`<div>
                      <dt>${label(k)}</dt>
                      <dd>${String(v)}</dd>
                    </div>`,
                )}
              </dl>
              ${(pv.preview.events || []).map((e) => html`<p>${e}</p>`)}`
          : ""}
      </section>
      ${me.role === "student" || can(me, "company.create")
        ? html`<form id="start" class="stack" novalidate>
            ${field({
              id: "seed2",
              name: "seed",
              label: "Seed (optional)",
              type: "number",
              value: seed,
              attrs: ' step="1" inputmode="numeric"',
              hint: "Leave blank for a random situation.",
            })}
            <div class="actions">
              <button class="btn btn-primary" type="submit">Start this scenario</button>
            </div>
          </form>`
        : ""}`,
    mount(root) {
      onSubmit(root, "#start", async (f) => {
        const body = {};
        if ((f.seed || "").trim()) {
          if (!/^-?\d+$/.test(f.seed.trim())) throw new Error("Seed must be a whole number.");
          body.seed = Number(f.seed);
        }
        const r = await api.post(`/scenarios/templates/${enc(tpl.id)}/start`, body);
        ctx.nav(`#/runs/${enc(r.run_id)}`);
      });
    },
  };
}

export async function run(ctx) {
  const { api, me, params } = ctx;
  const r = await api.get(`/scenarios/runs/${enc(params.id)}`);
  const tpl = (await api.get("/scenarios/templates", { limit: 100 })).items.find(
    (t) => t.id === r.data.template,
  );
  const stage = currentStage(tpl, r);
  const active = r.status === "ACTIVE" && stage;
  const hist = r.data.history || [];
  const names = new Map((tpl?.data?.stages || []).map((s) => [s.id, s.title || s.id]));
  const events = stage ? visibleEvents(stage, r.data.variables) : [];
  // Hints (FE-SCN-04): the server allows three per stage and records each use; staff may preview a tier without recording it.
  const hintInfo = active
    ? await api.get(`/coach/runs/${enc(params.id)}/hints`).catch(() => null)
    : null;
  const usedHere = hintInfo ? (hintInfo.by_stage || {})[stage.id] || 0 : 0,
    staffView = me.role !== "student";
  // A choice that ends the scenario needs your own evidence attached when the scenario asks for it (the server counts and checks it).
  const need = (tpl?.data?.evidence_requirements || []).length;
  const ends = new Set((tpl?.data?.stages || []).filter((x) => x.end).map((x) => x.id));
  const endingChoices = new Set(
    (stage?.choices || []).filter((c) => ends.has(c.goto)).map((c) => c.id),
  );
  let mineEvidence = [];
  if (active && need && endingChoices.size && me.role === "student") {
    const pf = await api.get(`/students/${enc(me.user_id)}/portfolio`).catch(() => ({ items: [] }));
    mineEvidence = (pf.items || []).flatMap((i) =>
      i.evidence.map((e) => ({ id: e.id, title: `${e.title} (${i.competency.code})` })),
    );
  }
  return {
    title: tpl?.data?.title || "Scenario run",
    nav: "scenarios",
    body: html`${pageHeader(tpl?.data?.title || "Scenario run", {
        sub: `Score so far: ${r.data.score}`,
        actions: html`<a class="btn btn-quiet" href="#/runs/${enc(params.id)}/replay"
            >Replay and compare</a
          ><a class="btn btn-quiet" href="#/scenarios">All scenarios</a>`,
      })}
      <div id="run-msg" aria-live="polite"></div>
      ${active
        ? html`<section class="scenario-stage" aria-labelledby="st-title">
            <h2 id="st-title">${stage.title || stage.id}</h2>
            <p class="narrative">${stage.narrative}</p>
            ${events.map((e) => notice("warn", e))}
            ${stage.time_limit_minutes
              ? html`<p class="hint">
                  Time limit for this stage: ${stage.time_limit_minutes} minutes. Late answers are
                  recorded as late.
                </p>`
              : ""}
            ${need && endingChoices.size
              ? html`<fieldset id="ev-pick">
                  <legend>Evidence to attach when you finish (choose at least ${need})</legend>
                  <p class="hint">
                    Required: ${(tpl.data.evidence_requirements || []).join("; ")}.
                    <a href="#/evidence/new">Capture new evidence</a> first if you have none.
                  </p>
                  ${mineEvidence.length
                    ? mineEvidence.map(
                        (e, i) =>
                          html`<span class="choice"
                            ><input type="checkbox" id="evp-${i}" value="${e.id}" /><label
                              for="evp-${i}"
                              >${e.title}</label
                            ></span
                          >`,
                      )
                    : html`<p class="table-empty">You have no evidence yet.</p>`}
                </fieldset>`
              : ""}
            <h3>What do you do?</h3>
            <ul class="choices">
              ${(stage.choices || []).map(
                (c) =>
                  html`<li>
                    <button
                      class="btn"
                      type="button"
                      data-choice="${c.id}"
                      ${endingChoices.has(c.id) ? html` data-ends="1"` : ""}
                    >
                      ${c.text}${endingChoices.has(c.id) ? " (finishes the scenario)" : ""}
                    </button>
                  </li>`,
              )}
            </ul>
            <div class="hint-box" aria-labelledby="h-hint">
              <h3 id="h-hint">Stuck?</h3>
              ${staffView
                ? html`<form id="hint-preview" class="inline-form" novalidate>
                    ${field({
                      id: "hint-tier",
                      name: "tier",
                      label: "Preview hint tier (1 to 3, nothing is recorded)",
                      type: "number",
                      value: 1,
                      attrs: ' inputmode="numeric" min="1" max="3" step="1"',
                    })}<button class="btn" type="submit">Show hint</button>
                  </form>`
                : html`<p class="hint">
                      You can ask for up to three hints on each stage. Each hint is a little more
                      direct, and your trainer can see how many you used.
                      ${usedHere ? `You have used ${usedHere} on this stage.` : ""}
                    </p>
                    <button
                      class="btn"
                      type="button"
                      id="hint-ask"
                      ${usedHere >= 3 ? html` disabled` : ""}
                    >
                      Give me a hint
                    </button>`}
              <div id="hint-out" aria-live="polite"></div>
            </div>
          </section>`
        : notice(
            "success",
            r.status === "ACTIVE"
              ? "This run has no further stage."
              : `This run is ${label(r.status).toLowerCase()}. Final score: ${r.data.score}.`,
            html`<a href="#/portfolio">Open your portfolio to find the evidence it captured.</a>`,
          )}
      ${Object.keys(r.data.variables || {}).length
        ? html`<section class="panel" aria-labelledby="h-var">
            <h2 id="h-var">Situation</h2>
            <dl class="kv">
              ${Object.entries(r.data.variables).map(
                ([k, v]) =>
                  html`<div>
                    <dt>${label(k)}</dt>
                    <dd>${String(v)}</dd>
                  </div>`,
              )}
            </dl>
          </section>`
        : ""}
      <section class="panel" aria-labelledby="h-hist">
        <h2 id="h-hist">Your choices</h2>
        ${table({
          caption: "Choices made in this run",
          rows: hist,
          emptyText: "No choices yet.",
          columns: [
            { label: "Stage", rowHeader: true, render: (h) => names.get(h.stage) || h.stage },
            { label: "Choice", render: (h) => h.choice },
            { label: "On time", render: (h) => (h.late ? "Late" : "Yes") },
            { label: "When", render: (h) => dateTime(h.at) },
          ],
        })}
      </section>`,
    mount(root) {
      const showHint = (h) => {
        root.querySelector("#hint-out").innerHTML = html`<p class="narrative">
            <strong>Hint ${h.tier} of ${h.of}.</strong> ${h.hint}
          </p>
          ${h.recorded
            ? html`<p class="hint">${h.remaining} left on this stage.</p>`
            : html`<p class="hint">Preview only; nothing was recorded.</p>`}`.toString();
      };
      root.querySelector("#hint-ask")?.addEventListener("click", async (ev) => {
        const b = ev.currentTarget;
        b.disabled = true;
        try {
          const h = await api.post(`/coach/runs/${enc(params.id)}/hint`, {});
          showHint(h);
          b.disabled = h.remaining <= 0;
        } catch (e) {
          b.disabled = false;
          root.querySelector("#hint-out").innerHTML = notice(
            "error",
            e.detail || e.message,
          ).toString();
        }
      });
      onSubmit(root, "#hint-preview", async (d) => {
        const t = (d.tier || "1").trim();
        if (!/^[1-3]$/.test(t)) throw new Error("Tier must be 1, 2 or 3.");
        showHint(await api.post(`/coach/runs/${enc(params.id)}/hint`, { tier: Number(t) }));
      });
      root.addEventListener("click", async (ev) => {
        const b = ev.target.closest("[data-choice]");
        if (!b) return;
        const refs = [...root.querySelectorAll("#ev-pick input:checked")].map((x) => x.value);
        if (b.dataset.ends && need && refs.length < need) {
          root.querySelector("#run-msg").innerHTML = notice(
            "error",
            `Tick at least ${need} piece${need === 1 ? "" : "s"} of your evidence before finishing.`,
          ).toString();
          return;
        }
        root.querySelectorAll("[data-choice]").forEach((x) => {
          x.disabled = true;
        });
        try {
          const out = await api.post(`/scenarios/runs/${enc(params.id)}/submit`, {
            choice_id: b.dataset.choice,
            ...(b.dataset.ends && refs.length ? { evidence_refs: refs } : {}),
          });
          toast(out.completed ? "Scenario complete." : "Choice recorded.");
          ctx.refresh();
        } catch (e) {
          root.querySelectorAll("[data-choice]").forEach((x) => {
            x.disabled = false;
          });
          root.querySelector("#run-msg").innerHTML = notice(
            "error",
            e.detail || e.message,
          ).toString();
        }
      });
    },
  };
}

export { empty };
