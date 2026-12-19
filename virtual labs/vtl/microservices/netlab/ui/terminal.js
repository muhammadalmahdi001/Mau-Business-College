// Terminal dock: one CLI session per device, tab completion from the simulator, history, and a paste-configuration dialog with preview.
import {
  h,
  get,
  post,
  mount,
  clear,
  attempt,
  dialog,
  field,
  callout,
  describeError,
  toast,
  table,
  badge,
  debounce,
  ApiError,
} from "./kit.js";
import { isHost } from "./netutil.js";

const buffers = new Map(); // `${project}:${device}` -> { lines: [{cls,text}], prompt, history: [], cursor }

export function terminalPanel(ctx) {
  const root = h("div", { class: "term" });
  const tabsEl = h("div", { class: "term-tabs" });
  const out = h("div", { class: "out", tabindex: 0, "aria-live": "polite" });
  const prompt = h("span", { class: "prompt" });
  const input = h("input", {
    type: "text",
    spellcheck: "false",
    autocomplete: "off",
    autocapitalize: "off",
    "aria-label": "Command line",
    class: "grow",
  });
  const sugg = h("div", { class: "sugg", hidden: true });
  const inRow = h("div", { class: "in" }, prompt, input);
  const tools = h("div", {
    class: "term-tools",
    style: {
      display: "flex",
      gap: "8px",
      padding: "6px 12px",
      borderTop: "1px solid #243a50",
      background: "#0a131b",
    },
  });
  root.append(tabsEl, out, sugg, inRow, tools);

  const open = []; // device ids with a tab
  let current = null;

  const key = (dev) => `${ctx.projectId()}:${dev}`;
  const buf = (dev) => {
    if (!buffers.has(key(dev)))
      buffers.set(key(dev), { lines: [], prompt: "", history: [], cursor: -1 });
    return buffers.get(key(dev));
  };

  function line(dev, cls, text) {
    const b = buf(dev);
    b.lines.push({ cls, text });
    if (b.lines.length > 1500) b.lines.splice(0, b.lines.length - 1500);
    if (current === dev) {
      out.append(h("div", { class: cls }, text));
      out.scrollTop = out.scrollHeight;
    }
  }

  function drawTabs() {
    mount(
      tabsEl,
      open.map((dev) =>
        h(
          "button",
          { type: "button", class: dev === current ? "on" : "", onclick: () => show(dev) },
          dev,
          h(
            "span",
            {
              class: "x",
              title: "Close tab",
              onclick: (e) => {
                e.stopPropagation();
                closeTab(dev);
              },
            },
            "×",
          ),
        ),
      ),
      h("button", { type: "button", title: "Open another device", onclick: pickDevice }, "+"),
    );
  }

  function pickDevice() {
    const t = ctx.topology();
    const choices = Object.values(t.devices).filter((d) => !open.includes(d.id));
    if (!choices.length) {
      toast("Every device already has a tab.");
      return;
    }
    const sel = field("Device", {
      type: "select",
      options: choices.map((d) => [d.id, `${d.id} (${d.kind})`]),
    });
    dialog({
      title: "Open a terminal",
      content: sel.node,
      buttons: [
        { label: "Cancel" },
        {
          label: "Open",
          kind: "primary",
          onClick: () => {
            openDevice(sel.get());
          },
        },
      ],
    });
  }

  function closeTab(dev) {
    const i = open.indexOf(dev);
    if (i < 0) return;
    open.splice(i, 1);
    if (current === dev) current = open[Math.max(0, i - 1)] || null;
    drawTabs();
    if (current) show(current);
    else {
      clear(out);
      prompt.textContent = "";
    }
  }

  async function show(dev) {
    current = dev;
    drawTabs();
    const b = buf(dev);
    clear(out);
    if (!b.lines.length) {
      const d = ctx.topology().devices[dev];
      line(
        dev,
        "dim",
        isHost(d)
          ? `${dev}: host shell. Type "help" for commands such as ifconfig, ping, traceroute, nslookup and curl.`
          : `${dev}: type ? for help. Tab completes. Up and down recall earlier commands.`,
      );
    } else out.append(...b.lines.map((l) => h("div", { class: l.cls }, l.text)));
    if (!b.prompt) await refreshPrompt(dev);
    prompt.textContent = b.prompt || `${dev}>`;
    out.scrollTop = out.scrollHeight;
    input.focus();
    drawTools(dev);
  }

  async function refreshPrompt(dev) {
    const d = ctx.topology().devices[dev];
    if (isHost(d)) {
      buf(dev).prompt = `${d.hostname}$`;
      return;
    }
    try {
      const r = await get(
        `/projects/${ctx.projectId()}/devices/${encodeURIComponent(dev)}/cli/complete?line=`,
      );
      buf(dev).prompt = r.prompt;
    } catch {
      buf(dev).prompt = `${dev}>`;
    }
  }

  function openDevice(dev) {
    if (!ctx.topology().devices[dev]) return;
    if (!open.includes(dev)) open.push(dev);
    show(dev);
  }

  // ---------------------------------------------------------------- running commands
  let busy = false;
  async function run(text) {
    const dev = current;
    if (!dev || busy) return;
    const b = buf(dev);
    busy = true;
    line(dev, "cmd", `${b.prompt} ${text}`);
    if (text.trim() && b.history[b.history.length - 1] !== text) b.history.push(text);
    b.cursor = -1;
    try {
      const res = await post(
        `/projects/${ctx.projectId()}/devices/${encodeURIComponent(dev)}/cli`,
        { line: text },
      );
      const o = res.outputs[0];
      if (o?.output) line(dev, "", o.output);
      b.prompt = res.prompt;
      if (current === dev) prompt.textContent = b.prompt;
      if (
        /^(configure|conf|end|exit|interface|ip |no |router|vlan|hostname|access-list|spanning|switchport|shutdown|write|copy|clear|reload)/i.test(
          text.trim(),
        ) ||
        res.mode === "config"
      )
        ctx.refresh({ quiet: true }).catch(() => {});
    } catch (e) {
      line(dev, "err", describeError(e));
    } finally {
      busy = false;
      sugg.hidden = true;
    }
  }

  let completing = 0;
  async function complete() {
    const dev = current;
    if (!dev) return;
    const text = input.value;
    const ticket = ++completing;
    try {
      const r = await get(
        `/projects/${ctx.projectId()}/devices/${encodeURIComponent(dev)}/cli/complete?line=${encodeURIComponent(text)}`,
      );
      if (ticket !== completing || dev !== current) return;
      const options = r.options || [];
      if (options.length === 1) {
        input.value = `${text.replace(/\S*$/, "")}${options[0]} `;
        sugg.hidden = true;
        return;
      }
      if (options.length > 1) {
        const prefix = commonPrefix(options);
        const word = text.match(/\S*$/)[0];
        if (prefix.length > word.length)
          input.value = text.slice(0, text.length - word.length) + prefix;
        sugg.hidden = false;
        sugg.textContent = options.join("   ");
      } else {
        sugg.hidden = false;
        sugg.textContent = "No completions.";
      }
    } catch {
      /* completion is best effort */
    }
  }

  const commonPrefix = (arr) =>
    arr.reduce((p, s) => {
      let i = 0;
      while (i < p.length && i < s.length && p[i] === s[i]) i += 1;
      return p.slice(0, i);
    }, arr[0] || "");

  input.addEventListener("keydown", (e) => {
    const b = current ? buf(current) : null;
    if (e.key === "Enter") {
      const v = input.value;
      input.value = "";
      sugg.hidden = true;
      run(v);
    } else if (e.key === "Tab") {
      e.preventDefault();
      complete();
    } else if (e.key === "ArrowUp" && b) {
      e.preventDefault();
      if (b.history.length) {
        b.cursor = b.cursor < 0 ? b.history.length - 1 : Math.max(0, b.cursor - 1);
        input.value = b.history[b.cursor];
      }
    } else if (e.key === "ArrowDown" && b) {
      e.preventDefault();
      if (b.cursor >= 0) {
        b.cursor += 1;
        input.value = b.cursor >= b.history.length ? "" : b.history[b.cursor];
        if (b.cursor >= b.history.length) b.cursor = -1;
      }
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      if (b) {
        b.lines = [];
        clear(out);
      }
    } else if (e.key === "c" && e.ctrlKey && !window.getSelection().toString()) {
      e.preventDefault();
      line(current, "dim", "^C");
      input.value = "";
    }
  });
  root.addEventListener("click", (e) => {
    if (!window.getSelection().toString() && !e.target.closest("button,select,input"))
      input.focus();
  });

  // ---------------------------------------------------------------- toolbar under the terminal
  function drawTools(dev) {
    const d = ctx.topology().devices[dev];
    const btn = (label, fn) =>
      h(
        "button",
        {
          class: "btn sm",
          style: { background: "#13273a", color: "#d6e2ee", borderColor: "#2a435b" },
          type: "button",
          onclick: fn,
        },
        label,
      );
    mount(
      tools,
      isHost(d) ? null : btn("Paste configuration", () => pasteDialog(dev)),
      isHost(d) ? null : btn("Show running-config", () => run("show running-config")),
      isHost(d) ? null : btn("Save to startup", () => run("write memory")),
      btn("Clear screen", () => {
        buf(dev).lines = [];
        clear(out);
      }),
      btn("Reset session", async () => {
        if (
          await attempt(
            () => post(`/projects/${ctx.projectId()}/devices/${encodeURIComponent(dev)}/cli/reset`),
            { ok: "Session reset to user mode" },
          )
        ) {
          buf(dev).prompt = "";
          await refreshPrompt(dev);
          prompt.textContent = buf(dev).prompt;
        }
      }),
      h("span", { class: "grow" }),
      h("span", { style: { color: "#7b8fa3", fontSize: "12px" } }, "Ctrl+L clears. Tab completes."),
    );
  }

  // ---------------------------------------------------------------- paste configuration
  function pasteDialog(dev) {
    const text = field("Configuration to apply", {
      type: "textarea",
      rows: 12,
      placeholder: "interface GigabitEthernet0/1\n ip address 10.0.0.1 255.255.255.0\n no shutdown",
    });
    text.input.style.minHeight = "220px";
    const remove = field(
      "Treat the pasted text as the full configuration and remove anything else",
      { type: "checkbox" },
    );
    const result = h("div");
    const preview = async () => {
      mount(result, h("p", { class: "muted" }, "Comparing with the running configuration…"));
      try {
        const r = await post(
          `/projects/${ctx.projectId()}/devices/${encodeURIComponent(dev)}/config`,
          { text: text.get(), preview: true, removeExtra: remove.get() },
        );
        mount(
          result,
          h(
            "div",
            { class: "stack", style: { gap: "8px" } },
            h(
              "div",
              { class: "row wrap" },
              badge(`${r.additions} addition${r.additions === 1 ? "" : "s"}`, "up"),
              badge(
                `${r.removals} removal${r.removals === 1 ? "" : "s"}`,
                r.removals ? "down" : "",
              ),
              badge(
                `${r.replacements} replacement${r.replacements === 1 ? "" : "s"}`,
                r.replacements ? "warn" : "",
              ),
            ),
            r.warnings?.length
              ? callout(
                  "warn",
                  h(
                    "ul",
                    { style: { margin: 0, paddingLeft: "18px" } },
                    r.warnings.map((w) =>
                      h("li", null, typeof w === "string" ? w : JSON.stringify(w)),
                    ),
                  ),
                )
              : null,
            h(
              "pre",
              {
                class: "mono",
                style: {
                  background: "var(--paper-2)",
                  padding: "8px",
                  borderRadius: "6px",
                  maxHeight: "180px",
                  overflow: "auto",
                },
              },
              r.commands.join("\n") || "No changes: the device already has this configuration.",
            ),
          ),
        );
      } catch (e) {
        mount(result, callout("bad", describeError(e)));
      }
    };
    dialog({
      title: `Paste configuration into ${dev}`,
      wide: true,
      content: h("div", { class: "form-stack" }, text.node, remove.node, result),
      buttons: [
        { label: "Close" },
        {
          label: "Preview changes",
          onClick: async () => {
            await preview();
            return false;
          },
        },
        {
          label: "Apply",
          kind: "primary",
          onClick: async () => {
            if (!text.get().trim()) {
              toast("Paste some configuration first.", "err");
              return false;
            }
            try {
              const r = await post(
                `/projects/${ctx.projectId()}/devices/${encodeURIComponent(dev)}/config`,
                { text: text.get() },
              );
              toast(`${r.applied} configuration lines applied`, "good");
              line(dev, "dim", `[pasted configuration: ${r.applied} lines applied]`);
              await ctx.refresh({ quiet: true });
              return true;
            } catch (e) {
              const errs = e instanceof ApiError ? e.details?.errors : null;
              if (errs) {
                mount(
                  result,
                  h(
                    "div",
                    { class: "stack", style: { gap: "8px" } },
                    callout(
                      "bad",
                      `${errs.length} line${errs.length === 1 ? "" : "s"} rejected. ${e.details.applied} other line${e.details.applied === 1 ? " was" : "s were"} applied; the rejected ones were skipped.`,
                    ),
                    table(
                      [
                        { label: "Line", key: "line" },
                        { label: "Text", render: (x) => h("code", null, x.text) },
                        { label: "Reason", key: "error" },
                      ],
                      errs,
                      { dense: true },
                    ),
                  ),
                );
                await ctx.refresh({ quiet: true }).catch(() => {});
              } else mount(result, callout("bad", describeError(e)));
              return false;
            }
          },
        },
      ],
    });
  }

  // Start on the selected device, or the first router/switch.
  function initial() {
    const sel = ctx.selection();
    const t = ctx.topology();
    const pick =
      (sel?.type === "device" && sel.id) ||
      Object.values(t.devices).find((d) => !isHost(d))?.id ||
      Object.keys(t.devices)[0];
    if (pick) openDevice(pick);
    else mount(out, h("div", { class: "dim" }, "Add a device to the canvas to open a terminal."));
  }
  setTimeout(initial, 0);

  ctx.on(
    debounce((type) => {
      if (type === "project") {
        const t = ctx.topology();
        for (const dev of [...open]) if (!t.devices[dev]) closeTab(dev);
      }
    }, 50),
  );

  return { node: root, flush: true, openDevice, onShow: () => input.focus() };
}
