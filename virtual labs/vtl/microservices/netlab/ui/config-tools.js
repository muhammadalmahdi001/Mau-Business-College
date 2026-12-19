// Config dock: what changed since the configuration was last saved, and recipes that write the commands for common tasks.
import {
  h,
  get,
  post,
  mount,
  field,
  badge,
  callout,
  card,
  table,
  empty,
  segmented,
  attempt,
  describeError,
  download,
  copyText,
  toast,
  ApiError,
  kv,
} from "./kit.js";
import { isHost, KIND_LABEL } from "./netutil.js";
import { diffLines, renderDiff, summarise } from "./diff.js";
import { RECIPES, recipesFor, interfaceNames } from "./config-builder.js";

export function configPanel(ctx) {
  const root = h("div", { class: "stack" });
  const bar = h("div", { class: "row wrap", style: { alignItems: "end" } });
  const body = h("div");
  root.append(bar, body);
  let section = "changes";
  let device = null;

  const devices = () => Object.values(ctx.topology().devices).filter((d) => !isHost(d));
  const base = () => `/projects/${ctx.projectId()}/devices/${encodeURIComponent(device)}`;

  function drawBar() {
    const list = devices();
    if (!list.length) {
      mount(
        bar,
        h("span", { class: "muted" }, "Add a router or switch to work with configuration."),
      );
      mount(body, "");
      return false;
    }
    if (!device || !ctx.topology().devices[device])
      device =
        (ctx.selection()?.type === "device" && list.find((d) => d.id === ctx.selection().id)?.id) ||
        list[0].id;
    const pick = field("Device", {
      type: "select",
      value: device,
      options: list.map((d) => [d.id, `${d.id} (${KIND_LABEL[d.kind]})`]),
    });
    pick.input.addEventListener("change", () => {
      device = pick.get();
      draw();
    });
    mount(
      bar,
      h("div", { style: { minWidth: "220px" } }, pick.node),
      segmented(
        [
          ["changes", "Unsaved changes"],
          ["recipes", "Recipes"],
        ],
        section,
        (k) => {
          section = k;
          draw();
        },
      ),
    );
    return true;
  }

  function draw() {
    if (!drawBar()) return;
    if (section === "changes") changes();
    else recipes();
  }

  // ---------------------------------------------------------------- unsaved changes
  async function changes() {
    mount(
      body,
      h("p", { class: "muted" }, "Comparing the running configuration with the saved one…"),
    );
    try {
      const running = await get(`${base()}/running-config`);
      // The saved copy is only readable through the CLI. Ask in a throwaway session so the learner's own terminal state is untouched.
      await post(`${base()}/cli/reset`);
      const shown = await post(`${base()}/cli`, { lines: ["enable", "show startup-config"] });
      await post(`${base()}/cli/reset`);
      const startup = (shown.outputs[shown.outputs.length - 1]?.output || "").trim();
      const neverSaved = /not present/i.test(startup);
      const lines = neverSaved ? [] : diffLines(startup, running.text.trim());
      const stats = neverSaved ? null : summarise(lines);
      mount(
        body,
        h(
          "div",
          { class: "stack" },
          neverSaved
            ? callout(
                "warn",
                h("b", null, "This device has never saved its configuration. "),
                'If it reloaded now it would come back with nothing. Save it with "write memory" in the terminal, or press Save below.',
              )
            : stats.added + stats.removed === 0
              ? callout(
                  "good",
                  h("b", null, "Nothing unsaved. "),
                  "The running configuration matches the saved startup configuration.",
                )
              : callout(
                  "warn",
                  h(
                    "b",
                    null,
                    `${stats.added} line${stats.added === 1 ? "" : "s"} added and ${stats.removed} removed since the last save. `,
                  ),
                  "A reload would lose these changes.",
                ),
          neverSaved ? null : stats.added + stats.removed ? renderDiff(lines) : null,
          h(
            "div",
            { class: "btn-row" },
            h("button", { class: "btn primary", type: "button", onclick: save }, "Save to startup"),
            h(
              "button",
              {
                class: "btn",
                type: "button",
                onclick: () => {
                  copyText(running.text);
                },
              },
              "Copy running config",
            ),
            h(
              "button",
              {
                class: "btn",
                type: "button",
                onclick: () => download(`${device}-running-config.txt`, running.text),
              },
              "Download",
            ),
            h("button", { class: "btn", type: "button", onclick: changes }, "Check again"),
          ),
          h(
            "details",
            null,
            h("summary", null, "Show the whole running configuration"),
            h(
              "pre",
              {
                class: "mono",
                style: {
                  background: "var(--paper-2)",
                  padding: "10px",
                  borderRadius: "6px",
                  maxHeight: "300px",
                  overflow: "auto",
                },
              },
              running.text,
            ),
          ),
        ),
      );
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  async function save() {
    try {
      await post(`${base()}/cli/reset`);
      await post(`${base()}/cli`, { lines: ["enable", "write memory"] });
      await post(`${base()}/cli/reset`);
      toast(`${device} configuration saved`, "good");
      changes();
    } catch (e) {
      toast(describeError(e), "err");
    }
  }

  // ---------------------------------------------------------------- recipes
  function recipes() {
    const dev = ctx.topology().devices[device];
    const available = recipesFor(dev);
    let current = available[0];
    const form = h("div", { class: "stack" });
    const result = h("div");

    const draw = () => {
      const picker = h(
        "div",
        { class: "picker" },
        available.map((r) =>
          h(
            "button",
            {
              type: "button",
              class: `opt ${r.id === current.id ? "on" : ""}`,
              onclick: () => {
                current = r;
                draw();
              },
            },
            h("b", null, r.title),
            h("span", null, r.blurb),
          ),
        ),
      );
      const inputs = {};
      const grid = h("div", { class: "form-grid" });
      const names = interfaceNames(dev);
      for (const f of current.fields) {
        let c;
        if (f.type === "interface")
          c = field(f.label, { type: "select", options: names, value: names[0] });
        else if (f.type === "ports")
          c = field(f.label, {
            value: names.slice(0, 2).join(", "),
            hint: `${f.hint}. This device has: ${names.join(", ")}`,
          });
        else if (f.type === "select")
          c = field(f.label, { type: "select", options: f.options, value: f.value });
        else if (f.type === "checkbox") c = field(f.label, { type: "checkbox", value: f.value });
        else if (f.type === "number") c = field(f.label, { type: "number", value: f.value });
        else c = field(f.label, { value: f.value ?? "", hint: f.hint || "" });
        inputs[f.key] = c;
        grid.append(c.node);
      }
      const text = field("The commands", {
        type: "textarea",
        rows: 9,
        hint: "Edit anything you like before applying.",
      });
      text.input.style.minHeight = "170px";
      const generate = () => {
        text.set(
          current.build(Object.fromEntries(Object.entries(inputs).map(([k, c]) => [k, c.get()]))),
        );
        mount(result, "");
      };
      for (const c of Object.values(inputs)) c.input.addEventListener("input", generate);
      for (const c of Object.values(inputs)) c.input.addEventListener("change", generate);
      generate();
      mount(
        form,
        h(
          "div",
          { class: "stack" },
          picker,
          card(
            current.title,
            h(
              "div",
              { class: "stack" },
              grid,
              text.node,
              h(
                "div",
                { class: "btn-row" },
                h(
                  "button",
                  { class: "btn", type: "button", onclick: () => preview(text.get()) },
                  "Preview the change",
                ),
                h(
                  "button",
                  { class: "btn primary", type: "button", onclick: () => apply(text.get()) },
                  `Apply to ${dev.id}`,
                ),
              ),
              result,
            ),
          ),
        ),
      );
    };

    async function preview(text) {
      mount(result, h("p", { class: "muted" }, "Comparing with the running configuration…"));
      try {
        const r = await post(`${base()}/config`, { text, preview: true });
        mount(
          result,
          h(
            "div",
            { class: "stack" },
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
                style: { background: "var(--paper-2)", padding: "8px", borderRadius: "6px" },
              },
              r.commands.join("\n") || "No changes: the device already has this.",
            ),
            h(
              "p",
              { class: "hint" },
              "The preview compares commands with the configuration. The simulator checks the syntax when you apply, and lists any line it rejects.",
            ),
          ),
        );
      } catch (e) {
        mount(result, callout("bad", describeError(e)));
      }
    }

    async function apply(text) {
      try {
        const r = await post(`${base()}/config`, { text });
        mount(
          result,
          callout(
            "good",
            h("b", null, "Applied. "),
            `${r.applied} configuration line${r.applied === 1 ? "" : "s"} accepted. The change is in the running configuration; save it to keep it across a reload.`,
          ),
        );
        await ctx.refresh({ quiet: true });
      } catch (e) {
        const errs = e instanceof ApiError ? e.details?.errors : null;
        if (errs) {
          mount(
            result,
            h(
              "div",
              { class: "stack" },
              callout(
                "bad",
                `${errs.length} line${errs.length === 1 ? "" : "s"} rejected. ${e.details.applied} other line${e.details.applied === 1 ? " was" : "s were"} applied.`,
              ),
              table(
                [
                  { label: "Line", key: "line" },
                  { label: "Command", render: (x) => h("code", null, x.text) },
                  { label: "Why", key: "error" },
                ],
                errs,
                { dense: true },
              ),
            ),
          );
          await ctx.refresh({ quiet: true }).catch(() => {});
        } else mount(result, callout("bad", describeError(e)));
      }
    }

    mount(body, form);
    draw();
  }

  ctx.on((type) => {
    if (
      type === "selection" &&
      ctx.selection()?.type === "device" &&
      ctx.topology().devices[ctx.selection().id] &&
      !isHost(ctx.topology().devices[ctx.selection().id]) &&
      ctx.selection().id !== device
    ) {
      device = ctx.selection().id;
      draw();
    }
  });
  draw();
  void empty;
  void kv;
  void attempt;
  void RECIPES;
  return { node: root, onShow: draw };
}
