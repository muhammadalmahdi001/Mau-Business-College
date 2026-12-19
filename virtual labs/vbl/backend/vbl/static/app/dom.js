// The few places that touch the DOM directly. Everything else renders strings.
export function formData(form) {
  const out = {};
  for (const [k, v] of new FormData(form)) out[k] = typeof v === "string" ? v : "";
  return out;
}

export function showFormError(form, message) {
  let box = form.querySelector("[data-error]");
  if (!box) {
    box = document.createElement("div");
    box.setAttribute("data-error", "");
    box.setAttribute("role", "alert");
    box.className = "form-error";
    form.prepend(box);
  }
  box.textContent = message || "";
  box.hidden = !message;
  if (message) box.scrollIntoView?.({ block: "nearest" });
}

// Wire a form: disables the submit button while the request runs, shows server errors inline (textContent only).
export function onSubmit(root, selector, handler) {
  const form = root.querySelector(selector);
  if (!form) return;
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector('button[type="submit"]');
    showFormError(form, "");
    if (btn) {
      btn.disabled = true;
      btn.setAttribute("aria-busy", "true");
    }
    try {
      await handler(formData(form), form);
    } catch (e) {
      showFormError(form, e?.detail || e?.message || "Something went wrong. Try again.");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.removeAttribute("aria-busy");
      }
    }
  });
}

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function announce(message) {
  const el = document.getElementById("live");
  if (!el) return;
  el.textContent = "";
  setTimeout(() => {
    el.textContent = message;
  }, 30);
}

// FE-FND-20: one success/error message pattern. Text only (textContent), announced politely, removed after a few seconds.
export function toast(message, kind = "success", ms = 6000) {
  const box = typeof document !== "undefined" && document.getElementById("toasts");
  if (!box) return null;
  const el = document.createElement("div");
  el.className = `toast toast-${kind === "error" ? "error" : "success"}`;
  el.setAttribute("role", kind === "error" ? "alert" : "status");
  el.textContent = message;
  box.appendChild(el);
  if (ms) setTimeout(() => el.remove(), ms);
  return el;
}

// FE-FND-19: confirmation before an irreversible action. Resolves true/false. Uses <dialog> (focus is trapped and Escape cancels);
// falls back to window.confirm where <dialog> is missing. Message is set with textContent.
export function confirmAction(
  message,
  { confirmText = "Yes, continue", cancelText = "Cancel", danger = true } = {},
) {
  if (typeof document === "undefined") return Promise.resolve(false);
  const d = document.createElement("dialog");
  if (typeof d.showModal !== "function")
    return Promise.resolve(typeof confirm === "function" ? confirm(message) : false);
  d.className = "confirm";
  d.setAttribute("aria-labelledby", "confirm-msg");
  const p = document.createElement("p");
  p.id = "confirm-msg";
  p.textContent = message;
  const row = document.createElement("div");
  row.className = "actions";
  const ok = document.createElement("button");
  ok.type = "button";
  ok.className = "btn " + (danger ? "btn-danger" : "btn-primary");
  ok.textContent = confirmText;
  const no = document.createElement("button");
  no.type = "button";
  no.className = "btn btn-quiet";
  no.textContent = cancelText;
  row.append(ok, no);
  d.append(p, row);
  document.body.appendChild(d);
  const opener = document.activeElement;
  return new Promise((resolve) => {
    const done = (v) => {
      d.close();
      d.remove();
      opener?.focus?.();
      resolve(v);
    };
    ok.addEventListener("click", () => done(true));
    no.addEventListener("click", () => done(false));
    d.addEventListener("cancel", (e) => {
      e.preventDefault();
      done(false);
    });
    d.showModal();
    no.focus();
  });
}

// Batch 46: ask for a line of text (a reason, a note) in a dialog. Resolves the trimmed text, or null when cancelled. Falls back to prompt().
// `check(text)` returns a problem message or "" and keeps the dialog open until the text is acceptable.
export function askText(
  title,
  {
    label = "Reason",
    value = "",
    confirmText = "Save",
    danger = false,
    multiline = false,
    check,
  } = {},
) {
  if (typeof document === "undefined") return Promise.resolve(null);
  const d = document.createElement("dialog");
  if (typeof d.showModal !== "function") {
    const v = typeof prompt === "function" ? prompt(`${title}\n${label}`, value) : null;
    return Promise.resolve(v === null ? null : v.trim());
  }
  d.className = "confirm";
  d.setAttribute("aria-labelledby", "ask-title");
  const h = document.createElement("p");
  h.id = "ask-title";
  h.textContent = title;
  const lab = document.createElement("label");
  lab.htmlFor = "ask-input";
  lab.textContent = label;
  const input = document.createElement(multiline ? "textarea" : "input");
  input.id = "ask-input";
  if (!multiline) input.type = "text";
  else input.rows = 4;
  input.value = value;
  const err = document.createElement("p");
  err.setAttribute("role", "alert");
  err.className = "form-error";
  err.hidden = true;
  const row = document.createElement("div");
  row.className = "actions";
  const ok = document.createElement("button");
  ok.type = "button";
  ok.className = "btn " + (danger ? "btn-danger" : "btn-primary");
  ok.textContent = confirmText;
  const no = document.createElement("button");
  no.type = "button";
  no.className = "btn btn-quiet";
  no.textContent = "Cancel";
  row.append(ok, no);
  d.append(h, lab, input, err, row);
  document.body.appendChild(d);
  const opener = document.activeElement;
  return new Promise((resolve) => {
    const done = (v) => {
      d.close();
      d.remove();
      opener?.focus?.();
      resolve(v);
    };
    const submit = () => {
      const t = input.value.trim(),
        p = check ? check(t) : "";
      if (p) {
        err.textContent = p;
        err.hidden = false;
        input.focus();
        return;
      }
      done(t);
    };
    ok.addEventListener("click", submit);
    no.addEventListener("click", () => done(null));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !multiline) {
        e.preventDefault();
        submit();
      }
    });
    d.addEventListener("cancel", (e) => {
      e.preventDefault();
      done(null);
    });
    d.showModal();
    input.focus();
  });
}
