import { h } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { announce } from "./a11y.mjs";

let host = null;
function ensureHost() {
  if (host && document.body.contains(host)) return host;
  host = h("div", { class: "toast-host", role: "region", "aria-label": "Notifications" });
  document.body.append(host);
  return host;
}

/** toast({title, body, kind:'ok'|'bad'|'warn'|'info', timeout, action:{label,onClick}}) */
export function toast({ title, body = "", kind = "info", timeout = 4500, action } = {}) {
  const el = h(
    "div",
    { class: ["toast", kind], role: kind === "bad" ? "alert" : "status" },
    icon(kind === "ok" ? "check-circle" : kind === "bad" || kind === "warn" ? "alert" : "info", {
      size: 18,
    }),
    h(
      "div",
      { class: "t-body" },
      title && h("div", { class: "t-title" }, title),
      body && h("div", { class: "small mut-2" }, body),
    ),
    action &&
      h(
        "button",
        {
          class: "btn sm ghost",
          onClick: () => {
            action.onClick?.();
            close();
          },
        },
        action.label,
      ),
    h(
      "button",
      { class: "btn sm ghost icon", "aria-label": "Dismiss", onClick: () => close() },
      icon("x", { size: 14 }),
    ),
  );
  const close = () => el.remove();
  ensureHost().append(el);
  while (host.children.length > 4) host.firstChild.remove();
  announce([title, body].filter(Boolean).join(". "));
  if (timeout > 0) setTimeout(close, timeout);
  return close;
}

export const ok = (title, body) => toast({ title, body, kind: "ok" });
export const fail = (title, body) => toast({ title, body, kind: "bad", timeout: 8000 });
export const warn = (title, body) => toast({ title, body, kind: "warn", timeout: 6000 });
export const info = (title, body) => toast({ title, body, kind: "info" });
