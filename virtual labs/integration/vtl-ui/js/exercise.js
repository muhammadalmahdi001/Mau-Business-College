// One exercise: read what it is for, set the inputs, run it, read the result, and (if it suits) add it to your portfolio.
import { html, raw, $, $$ } from "./html.js";
import { createForm } from "./forms.js";
import { renderResult } from "./results.js";
import { TOOLS } from "./tools.js";
import { runService, listWork, ApiError } from "./api.js";
import { pageHeader, notice, badge, crumbs, confirmDialog, toast, announce } from "./ui.js";
import { submitWork } from "./data.js";
import { when } from "./labels.js";

export async function exerciseView(ctx, areaSlug, slug) {
  const { model, me } = ctx,
    ex = model.exercise(areaSlug, slug);
  if (!ex)
    return {
      title: "Not found",
      body: html`${pageHeader({ title: "We could not find that exercise" })}${notice(
        "warn",
        html`<p>It may have moved. <a href="#/labs">Browse the labs</a> to find it.</p>`,
      )}`,
    };
  const tool = ex.tool ? TOOLS[ex.tool] : null,
    staff = me.role !== "student";
  let prev = null;
  if (!ex.stateful) {
    try {
      prev = (await listWork()).find((w) => w.id === ex.id) || null;
    } catch {
      /* the example is fine */
    }
  }
  const names = new Set(ex.fields.map((f) => f.name)),
    saved =
      prev?.lastInput && Object.keys(prev.lastInput).every((k) => names.has(k))
        ? prev.lastInput
        : null;
  const make = (initial) =>
    tool?.input ? tool.input(ex, initial) : createForm(ex.fields, initial);
  let form;
  try {
    form = make(saved || {});
  } catch {
    form = make({});
  }
  const canSubmit = !ex.stateful && !tool?.noPortfolio;

  const body = html`${crumbs([
      { text: "Labs", href: "#/labs" },
      { text: ex.area, href: `#/labs/${ex.areaSlug}` },
      { text: ex.title },
    ])}
    ${pageHeader({
      title: ex.title,
      sub: ex.summary,
      actions: html`${badge(ex.area, "muted")}${ex.audience === "staff"
        ? badge("Staff tool", "neutral")
        : ""}`,
    })}
    <div data-restored>
      ${saved
        ? notice(
            "info",
            html`<p>
              Your inputs from your last run (${when(prev.lastAt)}) are loaded.
              <button type="button" class="btn btn-quiet" data-example>
                Start again from the example
              </button>
            </p>`,
          )
        : ""}
    </div>
    <section class="panel" aria-labelledby="h-in">
      <h2 id="h-in">${tool?.input ? "Design it" : "Your inputs"}</h2>
      <form id="ex-form" novalidate>
        <div data-form-body>${form.markup}</div>
        <div class="form-error" data-form-error role="alert" hidden></div>
        <div class="actions form-actions">
          <button class="btn btn-primary" type="submit" data-run>
            ${tool?.input ? "Analyse" : "Run"}</button
          ><button type="button" class="btn" data-reset>Reset to the example</button
          ><span class="muted" data-status role="status"></span>
        </div>
      </form>
    </section>
    <div id="result" tabindex="-1"></div>`;

  return {
    title: ex.title,
    body,
    after(root) {
      const formEl = $("#ex-form", root),
        bodyEl = $("[data-form-body]", root),
        errEl = $("[data-form-error]", root),
        status = $("[data-status]", root),
        out = $("#result", root),
        runBtn = $("[data-run]", root);
      let lastValues = null;
      const bindForm = () => form.bind(bodyEl);
      bindForm();
      const showErr = (m) => {
        errEl.textContent = m;
        errEl.hidden = !m;
      };
      const reset = () => {
        form = make({});
        bodyEl.innerHTML = String(form.markup);
        bindForm();
        showErr("");
        out.innerHTML = "";
        const r = $("[data-restored]", root);
        if (r) r.innerHTML = "";
        announce("Inputs reset to the example.");
      };
      $("[data-reset]", root).addEventListener("click", reset);
      root.addEventListener("click", (e) => {
        if (e.target.closest("[data-example]")) reset();
      });

      function draw(r, values) {
        const staffRaw = staff
          ? html`<details class="raw-data">
              <summary>Show raw data</summary>
              <pre class="code-block">${JSON.stringify(r.result, null, 2)}</pre>
            </details>`
          : "";
        const resultHtml = tool?.result
          ? tool.result(r.result, { canPublish: me.role === "admin", exercise: ex })
          : renderResult(r.result);
        out.innerHTML = String(
          html`<section class="panel" aria-labelledby="h-res">
            <div class="page-head">
              <h2 id="h-res" tabindex="-1">Result</h2>
              <p class="muted">${r.attempt ? `Run ${r.attempt} · ` : ""}${r.ms} ms</p>
            </div>
            ${resultHtml}
            <div class="actions result-actions">
              ${canSubmit
                ? html`<button type="button" class="btn btn-primary" data-submit>
                    Add to my portfolio
                  </button>`
                : ""}<button type="button" class="btn" data-again>
                Change the inputs and run again
              </button>
            </div>
            <div data-submitted></div>
            ${staffRaw}
          </section>`,
        );
        form.mark?.(r.result);
        tool?.after?.(out, { values });
        $("[data-again]", out)?.addEventListener("click", () => {
          const f = $("#h-in", root);
          f.scrollIntoView({ block: "start" });
          $("input,select,textarea,button", bodyEl)?.focus();
        });
        $("[data-submit]", out)?.addEventListener("click", () =>
          addToPortfolio(r.result, values, out),
        );
        $("[data-publish]", out)?.addEventListener("click", async () => {
          const c = await confirmDialog({
            title: "Publish this timetable?",
            body: "It replaces the official timetable that learners and trainers see.",
            confirmLabel: "Publish",
          });
          if (!c.ok) return;
          await run({ ...values, save: "yes" });
        });
        const h = $("#h-res", out);
        h.scrollIntoView({ block: "start" });
        h.focus({ preventScroll: true });
        announce("Result ready.");
      }
      async function run(values) {
        runBtn.disabled = true;
        showErr("");
        status.textContent = "Running…";
        try {
          const r = await runService(ex.id, values);
          lastValues = values;
          draw(r, values);
          status.textContent = "";
        } catch (e) {
          status.textContent = "";
          showErr(e instanceof ApiError ? e.message : "Something went wrong. Try again.");
          errEl.scrollIntoView({ block: "nearest" });
        } finally {
          runBtn.disabled = false;
        }
      }
      formEl.addEventListener("submit", (e) => {
        e.preventDefault();
        const c = form.collect();
        if (c.errors) {
          showErr(
            c.errors.length === 1
              ? "One input needs fixing. It is marked below."
              : `${c.errors.length} inputs need fixing. They are marked below.`,
          );
          return;
        }
        run(c.values);
      });

      async function addToPortfolio(result, values, host) {
        const c = await confirmDialog({
          title: "Add this result to your portfolio?",
          body: "Your trainer can then review your inputs and this result.",
          confirmLabel: "Add to portfolio",
          field: {
            label: "A note for your trainer (optional)",
            placeholder: "What should they look at?",
          },
        });
        if (!c.ok) return;
        const box = $("[data-submitted]", host),
          btn = $("[data-submit]", host);
        btn.disabled = true;
        try {
          const s = await submitWork(ex, values, result, c.value.trim());
          box.innerHTML = String(
            notice(
              "success",
              html`<p>
                Added to your portfolio as version ${s.version}.
                <a href="#/portfolio">Open my portfolio</a>
              </p>`,
            ),
          );
          toast("Added to your portfolio.");
        } catch (e) {
          box.innerHTML = String(notice("error", html`<p>${e.message}</p>`));
        } finally {
          btn.disabled = false;
        }
      }
    },
  };
}
