// Small shared pieces that match the Virtual Business Lab: page headers, notices, empty states, toasts and confirm dialogs.
import { html, raw, esc, $ } from "./html.js";

export const pageHeader = ({ title, sub = "", actions = "" }) =>
  html`<div class="page-head">
    <div>
      <h1 id="page-title" tabindex="-1">${title}</h1>
      ${sub ? html`<p class="sub">${sub}</p>` : ""}
    </div>
    ${actions ? html`<div class="actions">${actions}</div>` : ""}
  </div>`;
export const notice = (kind, body, title = "") =>
  html`<div
    class="notice notice-${kind}"
    role="${kind === "error" || kind === "warn" ? "alert" : "status"}"
  >
    ${title ? html`<h2>${title}</h2>` : ""}${body}
  </div>`;
export const empty = ({ title, text = "", action = "" }) =>
  html`<div class="empty">
    <h2>${title}</h2>
    ${text ? html`<p class="muted">${text}</p>` : ""}${action}
  </div>`;
export const badge = (text, kind = "neutral") =>
  html`<span class="badge badge-${kind}">${text}</span>`;
export const stat = (label, value, note = "") =>
  html`<div class="stat">
    <dt>${label}</dt>
    <dd>${value}</dd>
    ${note ? html`<p class="muted">${note}</p>` : ""}
  </div>`;
export const bar = (value, max, label) =>
  html`<progress value="${value}" max="${Math.max(1, max)}" aria-label="${label}">
    ${value} of ${max}
  </progress>`;
export const crumbs = (items) =>
  html`<nav class="crumbs" aria-label="You are here">
    <ol>
      ${items.map(
        (c, i) =>
          html`<li>
            ${c.href && i < items.length - 1
              ? html`<a href="${c.href}">${c.text}</a>`
              : html`<span aria-current="${i === items.length - 1 ? "page" : "false"}"
                  >${c.text}</span
                >`}
          </li>`,
      )}
    </ol>
  </nav>`;

export function announce(msg) {
  const l = $("#live");
  if (l) {
    l.textContent = "";
    setTimeout(() => {
      l.textContent = msg;
    }, 30);
  }
}
export function toast(msg, kind = "success") {
  const host = $("#toasts");
  if (!host) return;
  const t = document.createElement("div");
  t.className = `toast toast-${kind}`;
  t.setAttribute("role", kind === "error" ? "alert" : "status");
  t.textContent = msg;
  host.append(t);
  setTimeout(() => t.remove(), kind === "error" ? 9000 : 5000);
}
/** A confirmation the keyboard can answer. Resolves to { ok, value } where value is the optional text field. */
export function confirmDialog({ title, body = "", confirmLabel = "Confirm", field = null }) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "confirm";
    d.setAttribute("aria-labelledby", "dlg-title");
    d.innerHTML = String(
      html`<form method="dialog">
        <h2 id="dlg-title">${title}</h2>
        ${body ? html`<p>${body}</p>` : ""}${field
          ? html`<div class="field">
              <label for="dlg-field">${field.label}</label
              ><textarea
                id="dlg-field"
                rows="3"
                maxlength="300"
                placeholder="${field.placeholder || ""}"
              ></textarea>
            </div>`
          : ""}
        <div class="actions">
          <button class="btn btn-primary" value="ok">${confirmLabel}</button
          ><button class="btn" value="cancel">Cancel</button>
        </div>
      </form>`,
    );
    document.body.append(d);
    d.addEventListener("close", () => {
      const ok = d.returnValue === "ok",
        value = $("#dlg-field", d)?.value ?? "";
      d.remove();
      resolve({ ok, value });
    });
    d.showModal();
  });
}
export const printPage = () => window.print();
export { raw, esc };
