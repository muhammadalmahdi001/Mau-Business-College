// Batch 34: import customers, suppliers, products and employees with a validation preview (FE-ADM-10).
import { html } from "./html.js";
import { pageHeader, table, notice, field, statusBadge } from "./components.js";
import { onSubmit, toast, confirmAction } from "./dom.js";
import { dateTime, label } from "./format.js";
import { companyHref } from "./layout.js";

const enc = encodeURIComponent;
const MAX_CSV = 600 * 1024; // the API body limit is about 1 MB by default

export const templateList = (t) =>
  Object.entries(t || {}).map(([target, s]) => ({
    target,
    columns: s.columns || [],
    required: s.required || [],
  }));

// The preview the person sees before anything is imported. Pure so it can be tested without a browser.
export function previewHtml(res) {
  const bad = res.error_count || 0;
  return html`<section class="panel" aria-labelledby="h-prev">
    <h2 id="h-prev" tabindex="-1">Check result</h2>
    <dl class="stats">
      <div class="stat">
        <dt>Rows ready to import</dt>
        <dd>${res.valid}</dd>
      </div>
      <div class="stat">
        <dt>Rows with problems</dt>
        <dd>${bad}</dd>
      </div>
    </dl>
    ${bad
      ? table({
          caption: "Rows with problems",
          rows: res.errors || [],
          columns: [
            {
              label: "Line",
              num: true,
              render: (e) => (e.line === null || e.line === undefined ? "" : e.line),
            },
            { label: "What to fix", rowHeader: true, render: (e) => (e.problems || []).join(" ") },
          ],
        })
      : notice("success", "Every row passed. Nothing has been imported yet.")}
    ${bad > (res.errors || []).length
      ? html`<p class="hint">
          Only the first ${(res.errors || []).length} problems are listed. Fix these and check
          again.
        </p>`
      : ""}
    <div class="actions">
      ${res.valid && !bad
        ? html`<button
            class="btn btn-primary"
            type="button"
            data-commit="${res.job_id}"
            data-skip="0"
          >
            Import ${res.valid} row${res.valid === 1 ? "" : "s"}
          </button>`
        : ""}
      ${res.valid && bad
        ? html`<button class="btn" type="button" data-commit="${res.job_id}" data-skip="1">
            Import only the ${res.valid} good row${res.valid === 1 ? "" : "s"}
          </button>`
        : ""}
    </div>
  </section>`;
}

export async function importPage(ctx) {
  const { api, company: c } = ctx;
  const [tpl, jobs] = await Promise.all([
    api.get("/import/templates"),
    api.get(`/import/${enc(c.id)}/jobs`, { limit: 10 }).catch(() => ({ items: [] })),
  ]);
  const list = templateList(tpl);
  return {
    title: "Import records",
    company: c,
    tab: "import",
    nav: "companies",
    body: html`${pageHeader("Import records", {
        sub: "Check a CSV first. Nothing is added until you confirm.",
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
          hint: "Amounts ending in _minor are whole numbers in minor units (for KES, cents).",
        })}
        <div class="actions">
          <button class="btn btn-primary" type="submit">Check the file</button>
        </div>
      </form>
      <div id="imp-result" aria-live="polite"></div>
      <section class="panel" aria-labelledby="h-cols">
        <h2 id="h-cols">Columns each file needs</h2>
        ${table({
          caption: "Import columns",
          rows: list,
          columns: [
            { label: "Import", rowHeader: true, render: (t) => label(t.target) },
            { label: "Required columns", render: (t) => t.required.join(", ") },
            { label: "All columns", render: (t) => t.columns.join(", ") },
          ],
        })}
      </section>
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
      const out = root.querySelector("#imp-result");
      onSubmit(root, "#imp", async (d, form) => {
        let text = (d.csv || "").trim();
        const f = form.querySelector("#imp-file")?.files?.[0];
        if (f) {
          if (f.size > MAX_CSV)
            throw new Error("That file is too large. Split it into files under about 600 KB.");
          text = await f.text();
        }
        if (!text.trim()) throw new Error("Choose a file or paste the CSV rows first.");
        const res = await api.post(`/import/${enc(c.id)}/${enc(d.target)}/validate`, { csv: text });
        out.innerHTML = previewHtml(res).toString();
        out.querySelector("#h-prev")?.focus?.();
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
          await api.post(`/import/jobs/${enc(b.dataset.commit)}/commit`, { skip_invalid: skip });
          toast("Import complete.");
          ctx.nav(companyHref(c.id, "/import") + "?done=1");
        } catch (e) {
          b.disabled = false;
          toast(e.detail || e.message, "error");
        }
      });
    },
  };
}
