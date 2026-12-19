// Shared building blocks. All return html`` fragments, so anything dynamic is escaped by default.
import { html, raw, token } from "./html.js";
import { money, label } from "./format.js";
import { t } from "./i18n.js";

export function pageHeader(title, { sub, actions } = {}) {
  return html`<header class="page-head">
    <div>
      <h1 id="page-title" tabindex="-1">${title}</h1>
      ${sub ? html`<p class="sub">${sub}</p>` : ""}
    </div>
    ${actions ? html`<div class="actions">${actions}</div>` : ""}
  </header>`;
}

export function notice(kind, text, extra) {
  const role = kind === "error" ? "alert" : "status";
  return html`<div class="notice notice-${kind}" role="${role}">
    <p>${text}</p>
    ${extra || ""}
  </div>`;
}

export function empty(title, hint, action) {
  return html`<div class="empty">
    <h2>${title}</h2>
    ${hint ? html`<p>${hint}</p>` : ""}${action || ""}
  </div>`;
}

export function badge(text, tone = "neutral") {
  return html`<span class="badge badge-${token(tone)}">${t(label(text))}</span>`;
}

const STATUS_TONE = {
  ACTIVE: "good",
  OPEN: "good",
  PAID: "good",
  APPROVED: "good",
  COMPETENT: "good",
  DONE: "good",
  GREEN: "good",
  AMBER: "warn",
  DRAFT: "warn",
  SUBMITTED: "warn",
  IN_REVIEW: "warn",
  IN_PROGRESS: "warn",
  PENDING: "warn",
  RED: "bad",
  CLOSED: "muted",
  ARCHIVED: "muted",
  NOT_YET_COMPETENT: "bad",
  REJECTED: "bad",
  DEAD: "bad",
  FAILED: "bad",
};
export const statusBadge = (s) => badge(s, STATUS_TONE[String(s).toUpperCase()] || "neutral");

// Money in a ledger column: tabular figures, red ink when negative.
export function amount(minor, currency, { blankZero = false } = {}) {
  if (minor === null || minor === undefined) return "";
  if (blankZero && Number(minor) === 0) return html`<span class="amt zero">&ndash;</span>`;
  return html`<span class="amt${Number(minor) < 0 ? " neg" : ""}">${money(minor, currency)}</span>`;
}

/**
 * columns: [{ key, label, num?, rowHeader?, render?(row) }]   foot: [cell,...] (same order as columns)
 * The wrapper is a focusable named region so a keyboard user can scroll a wide table (TE019).
 */
export function table({ caption, columns, rows, foot, emptyText = t("Nothing to show yet."), id }) {
  if (!rows || !rows.length) return html`<p class="table-empty">${emptyText}</p>`;
  const head = columns.map(
    (c) => html`<th scope="col" ${c.num ? raw(' class="num"') : ""}>${c.label}</th>`,
  );
  const body = rows.map(
    (r) =>
      html`<tr>
        ${columns.map((c) => {
          const v = c.render ? c.render(r) : r[c.key];
          const cls = c.num ? ' class="num"' : "";
          return c.rowHeader
            ? html`<th scope="row" ${raw(cls)}>${v}</th>`
            : html`<td${raw(cls)}>${v}</td>`;
        })}
      </tr>`,
  );
  const f = foot
    ? html`<tfoot>
        <tr class="total">
          ${foot.map((v, i) =>
            i === 0
              ? html`<th scope="row">${v}</th>`
              : html`<td${columns[i]?.num ? raw(' class="num"') : ""}>${v}</td>`,
          )}
        </tr>
      </tfoot>`
    : "";
  return html`<div class="table-wrap" role="region" aria-label="${caption}" tabindex="0"><table${id ? html` id="${token(id)}"` : ""}><caption class="sr-only">${caption}</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${f}</table></div>`;
}

export function pager({ total, limit, offset }, hrefFor) {
  if (!total || total <= limit) return "";
  const page = Math.floor(offset / limit) + 1,
    pages = Math.ceil(total / limit);
  const prev =
    offset > 0
      ? html`<a class="btn btn-quiet" href="${hrefFor(Math.max(0, offset - limit))}" rel="prev"
          >${t("Previous")}</a
        >`
      : "";
  const next =
    offset + limit < total
      ? html`<a class="btn btn-quiet" href="${hrefFor(offset + limit)}" rel="next">${t("Next")}</a>`
      : "";
  return html`<nav class="pager" aria-label="${t("Pages")}">
    <span>${t("Page {page} of {pages} ({total} rows)", { page, pages, total })}</span>${prev}${next}
  </nav>`;
}

export function stat(name, value, hint) {
  return html`<div class="stat">
    <dt>${name}</dt>
    <dd>${value}</dd>
    ${hint ? html`<p>${hint}</p>` : ""}
  </div>`;
}

export function field({
  id,
  label: text,
  type = "text",
  value = "",
  required = false,
  hint,
  name,
  attrs = "",
  options,
}) {
  const i = token(id),
    n = name || i;
  const hintId = hint ? `${i}-hint` : "";
  const describedby = hint ? html` aria-describedby="${hintId}"` : "";
  let control;
  if (options) {
    control = html`<select id="${i}" name="${n}" ${required ? raw(" required") : ""}${describedby}>
      ${options.map(
        (o) =>
          html`<option
            value="${o.value}"
            ${String(o.value) === String(value) ? raw(" selected") : ""}
          >
            ${o.label}
          </option>`,
      )}
    </select>`;
  } else if (type === "textarea") {
    control = html`<textarea
      id="${i}"
      name="${n}"
      rows="5"
      ${required ? raw(" required") : ""}${describedby}
    >
${value}</textarea
    >`;
  } else {
    control = html`<input
      id="${i}"
      name="${n}"
      type="${type}"
      value="${value}"
      ${required ? raw(" required") : ""}${describedby}${raw(attrs)}
    />`;
  }
  return html`<div class="field">
    <label for="${i}"
      >${text}${required ? html`<span class="req"> ${t("(required)")}</span>` : ""}</label
    >${control}${hint ? html`<p class="hint" id="${hintId}">${hint}</p>` : ""}
  </div>`;
}

export function dateRange({
  action,
  from,
  to,
  fromName = "from",
  toName = "to",
  label: l = t("Period"),
}) {
  return html`<form class="inline-form" data-nav="${action}" aria-label="${l}">
    ${field({
      id: "f-from",
      name: fromName,
      label: t("From"),
      type: "date",
      value: from,
      required: true,
    })}
    ${field({ id: "f-to", name: toName, label: t("To"), type: "date", value: to, required: true })}
    <button class="btn" type="submit">${t("Show")}</button>
  </form>`;
}

export function asAtForm({ action, as_at }) {
  return html`<form class="inline-form" data-nav="${action}" aria-label="${t("Report date")}">
    ${field({
      id: "f-asat",
      name: "as_at",
      label: t("As at"),
      type: "date",
      value: as_at,
      required: true,
    })}
    <button class="btn" type="submit">${t("Show")}</button>
  </form>`;
}

// Explains an ApiError in the interface's own voice: what happened and what to do.
export function errorView(
  err,
  { backHref = "#/", backText = t("Back to the dashboard"), asPage = false } = {},
) {
  const s = err?.status;
  let title, text;
  if (s === 403) {
    title = t("Your role can't open this");
    text = err.detail || t("Ask your trainer or administrator if you need access.");
  } else if (s === 404) {
    title = t("We couldn't find that");
    text = t("It may belong to another company or institution, or it no longer exists.");
  } else if (s === 0) {
    title = t("You're offline");
    text = err.detail;
  } else if (s === 422) {
    title = t("Check the details");
    text = err.detail || t("Some values aren't valid.");
  } else if (s === 429) {
    title = t("Too many requests");
    text = t("Wait a moment, then try again.");
  } else {
    title = t("Something went wrong");
    text = err?.detail || String(err?.message || err);
  }
  return html`<div class="notice notice-error" role="alert">
    ${asPage ? html`<h1 id="page-title" tabindex="-1">${title}</h1>` : html`<h2>${title}</h2>`}
    <p>${text}</p>
    ${err?.requestId ? html`<p class="hint">${t("Reference")}: ${err.requestId}</p>` : ""}
    <p><a class="btn" href="${backHref}">${backText}</a></p>
  </div>`;
}

// A platform administrator holds "*". The server still decides every request; this only shapes what is offered.
export function can(me, ...perms) {
  return (
    !!me &&
    ((me.permissions || []).includes("*") || perms.some((p) => (me.permissions || []).includes(p)))
  );
}
