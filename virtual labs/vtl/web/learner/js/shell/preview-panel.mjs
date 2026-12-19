// Browser preview: shows the web app a learner is running in their terminal (node server.js, flask run, python -m http.server…).
// The app is opened on the preview origin (see microservices/terminal/preview.mjs), inside an <iframe> or a new tab.
// It watches which ports the learner's own programs listen on, so a freshly started server appears here by itself.
import { h, clear } from "../lib/dom.mjs";
import * as toast from "../lib/toast.mjs";
import { term, previewUrl } from "./client.mjs";

export function createPreviewPanel({ onOpenChange, onPorts, yourPort = 0 } = {}) {
  const st = {
    open: false,
    ports: [],
    port: null,
    path: "/",
    info: null,
    dismissed: new Set(),
    seen: new Set(),
    timer: null,
    url: "",
    busy: false,
    error: "",
  };

  const sel = h("select", {
    class: "pk-select pv-port",
    "aria-label": "Port to preview",
    onChange: (e) => choose(Number(e.target.value)),
  });
  const pathIn = h("input", {
    class: "pk-input pv-path",
    type: "text",
    value: "/",
    "aria-label": "Path inside your app",
    spellcheck: "false",
    autocomplete: "off",
    onKeydown: (e) => {
      if (e.key === "Enter") {
        st.path = normPath(pathIn.value);
        load();
      }
    },
  });
  const frame = h("iframe", {
    class: "pv-frame",
    title: "Preview of your app",
    sandbox:
      "allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock",
    referrerpolicy: "same-origin",
    hidden: true,
  });
  const empty = h("div", { class: "pv-empty" });
  const bar = h(
    "div",
    { class: "pv-bar" },
    h("strong", { class: "pv-title" }, "Preview"),
    sel,
    pathIn,
    h(
      "button",
      {
        class: "btn sm ghost",
        type: "button",
        title: "Reload",
        "aria-label": "Reload preview",
        onClick: () => reload(),
      },
      "⟳",
    ),
    h(
      "button",
      {
        class: "btn sm ghost",
        type: "button",
        title: "Open in a new tab",
        "aria-label": "Open preview in a new tab",
        onClick: () => openTab(),
      },
      "↗",
    ),
    h(
      "button",
      {
        class: "btn sm ghost",
        type: "button",
        title: "Close preview",
        "aria-label": "Close preview",
        onClick: () => close(true),
      },
      "×",
    ),
  );
  const root = h(
    "div",
    { class: "pv", hidden: true },
    bar,
    h("div", { class: "pv-body" }, frame, empty),
  );

  const normPath = (p) => {
    const v = String(p || "/").trim();
    return v.startsWith("/") ? v : `/${v}`;
  };

  function paintEmpty() {
    clear(empty);
    if (st.error) {
      empty.append(h("p", { class: "pk-bad" }, st.error));
    }
    empty.append(
      h("h4", null, "Nothing is running yet"),
      h(
        "p",
        null,
        "Start your app in a terminal, for example ",
        h("code", null, "npm start"),
        " or ",
        h("code", null, "python app.py"),
        ". It appears here automatically.",
      ),
      h(
        "p",
        { class: "muted small" },
        "The lab is shared, so use your own port: ",
        h("code", null, yourPort ? `PORT=${yourPort}` : "$PORT"),
        " (it is also in the ",
        h("code", null, "$PORT"),
        " variable). Servers must listen on 0.0.0.0 or localhost.",
      ),
    );
    empty.hidden = false;
    frame.hidden = true;
  }

  function paintSelect() {
    clear(sel);
    if (!st.ports.length) sel.append(h("option", { value: "" }, "no app running"));
    for (const p of st.ports)
      sel.append(
        h(
          "option",
          { value: String(p.port), selected: p.port === st.port },
          `${p.port}${p.comm ? ` · ${p.comm}` : ""}`,
        ),
      );
    sel.disabled = !st.ports.length;
  }

  async function load() {
    if (!st.port) {
      paintEmpty();
      return;
    }
    try {
      const r = await term.preview(st.port, st.path);
      st.info = r;
      st.url = previewUrl(r, r.path);
      st.error = "";
      empty.hidden = true;
      frame.hidden = false;
      frame.src = st.url;
    } catch (e) {
      st.error = e.message;
      paintEmpty();
    }
  }

  function reload() {
    if (!st.port) {
      poll();
      return;
    }
    if (frame.src && !frame.hidden) {
      try {
        frame.contentWindow.location.reload();
      } catch {
        frame.src = st.url;
      }
    } else load();
  }

  async function choose(port) {
    if (!port) return;
    st.port = port;
    st.dismissed.delete(port);
    paintSelect();
    await load();
  }

  function openTab() {
    if (!st.url) {
      toast.info("Nothing to open yet", "Start your app first.");
      return;
    }
    window.open(st.url, "_blank", "noopener");
  }

  async function poll() {
    let r;
    try {
      r = await term.ports();
    } catch {
      return;
    }
    st.info = r.preview;
    const ports = r.ports || [];
    const gone = st.port && !ports.some((p) => p.port === st.port);
    const fresh = ports.filter((p) => !st.seen.has(p.port));
    st.seen = new Set(ports.map((p) => p.port));
    st.ports = ports;
    onPorts?.(ports);
    if (!r.preview?.enabled) {
      st.error = "Preview is switched off on this server.";
      if (st.open) paintEmpty();
      return;
    }
    // A server just started: show it. A port the learner closed by hand is not forced open again while it keeps running.
    for (const p of fresh) {
      if (st.dismissed.has(p.port)) continue;
      if (!st.open) {
        open(p.port);
        toast.info("Your app is running", `Opened a preview of port ${p.port}.`);
      } else if (!st.port || gone) await choose(p.port);
      break;
    }
    if (st.open) {
      if (gone) {
        st.port = ports[0]?.port || null;
        if (st.port) await load();
      }
      if (!st.port && ports.length) ((st.port = ports[0].port), await load());
      paintSelect();
      if (!st.port) paintEmpty();
    }
  }

  function open(port) {
    st.open = true;
    root.hidden = false;
    if (port) {
      st.port = port;
      st.dismissed.delete(port);
    }
    paintSelect();
    if (st.port) load();
    else paintEmpty();
    onOpenChange?.(true);
    poll();
  }

  function close(byUser) {
    st.open = false;
    root.hidden = true;
    frame.src = "about:blank";
    if (byUser && st.port) st.dismissed.add(st.port);
    onOpenChange?.(false);
  }

  paintSelect();
  paintEmpty();
  st.timer = setInterval(() => {
    if (root.isConnected) poll();
  }, 3000);
  poll();
  return {
    el: root,
    open,
    close,
    toggle: () => (st.open ? close(true) : open()),
    refresh: poll,
    reload,
    isOpen: () => st.open,
    ports: () => st.ports,
    dispose: () => clearInterval(st.timer),
  };
}
