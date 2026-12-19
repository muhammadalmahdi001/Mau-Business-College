import { h } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { trapFocus } from "./a11y.mjs";
import { uid } from "./util.mjs";

/** Open a modal dialog. `body` is a Node; `actions` are button descriptors. Returns { close, el }. */
export function openModal({
  title,
  body,
  actions = [],
  wide = false,
  onClose,
  dismissible = true,
}) {
  const titleId = uid("modal-title");
  let release = () => {};
  let closed = false;
  const close = (result) => {
    if (closed) return;
    closed = true;
    release();
    backdrop.remove();
    document.removeEventListener("keydown", onKey, true);
    onClose?.(result);
  };
  const onKey = (e) => {
    if (e.key === "Escape" && dismissible) {
      e.stopPropagation();
      close(undefined);
    }
  };
  const foot = actions.length
    ? h(
        "div",
        { class: "modal-foot" },
        actions.map((a) =>
          h(
            "button",
            {
              class: ["btn", a.primary && "primary", a.danger && "danger"],
              type: "button",
              dataset: { action: a.id || a.label },
              onClick: async (e) => {
                const r = a.onClick ? await a.onClick(e, close) : undefined;
                if (r !== false && !a.keepOpen) close(a.result);
              },
            },
            a.label,
          ),
        ),
      )
    : null;
  const modal = h(
    "div",
    {
      class: ["modal", wide && "wide"],
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": titleId,
    },
    h(
      "div",
      { class: "modal-head" },
      h("h2", { id: titleId }, title),
      dismissible &&
        h(
          "button",
          {
            class: "btn ghost icon",
            "aria-label": "Close dialog",
            onClick: () => close(undefined),
          },
          icon("x"),
        ),
    ),
    h("div", { class: "modal-body" }, body),
    foot,
  );
  const backdrop = h(
    "div",
    {
      class: "modal-backdrop",
      onMousedown: (e) => {
        if (e.target === backdrop && dismissible) close(undefined);
      },
    },
    modal,
  );
  document.body.append(backdrop);
  document.addEventListener("keydown", onKey, true);
  release = trapFocus(modal);
  const first =
    modal.querySelector("[autofocus], input, textarea, select") ||
    modal.querySelector(".modal-foot .btn.primary") ||
    modal.querySelector("button");
  setTimeout(() => first?.focus(), 0);
  return { close, el: modal };
}

export function confirmDialog({
  title = "Are you sure?",
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
}) {
  return new Promise((resolve) => {
    openModal({
      title,
      body: h("p", null, message),
      onClose: (r) => resolve(r === true),
      actions: [
        { label: cancelLabel, result: false },
        { label: confirmLabel, primary: !danger, danger, result: true },
      ],
    });
  });
}

/** Ask for one line (or several) of text. Resolves to the string or null if cancelled. */
export function promptDialog({
  title,
  label,
  value = "",
  multiline = false,
  placeholder = "",
  validate,
  confirmLabel = "Save",
}) {
  return new Promise((resolve) => {
    const id = uid("prompt");
    const input = multiline
      ? h("textarea", { class: "textarea", id, rows: 5, placeholder }, value)
      : h("input", { class: "input", id, value, placeholder, type: "text" });
    const err = h("div", { class: "field-error", role: "alert" });
    const body = h("div", null, h("label", { class: "label", for: id }, label), input, err);
    let result = null;
    const submit = () => {
      const v = input.value.trim();
      const msg = validate ? validate(v) : null;
      if (msg) {
        err.textContent = msg;
        input.setAttribute("aria-invalid", "true");
        return false;
      }
      result = v;
      return true;
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !multiline) {
        e.preventDefault();
        if (submit()) m.close(result);
      }
    });
    const m = openModal({
      title,
      body,
      onClose: (r) => resolve(typeof r === "string" ? r : null),
      actions: [
        { label: "Cancel" },
        {
          label: confirmLabel,
          primary: true,
          keepOpen: true,
          onClick: (e, close) => {
            if (submit()) close(result);
            return false;
          },
        },
      ],
    });
  });
}
