// History dock: snapshots with a diff against the present, fault injection, device logs, and the live event feed.
import {
  h,
  get,
  post,
  del,
  mount,
  field,
  badge,
  callout,
  table,
  fmt,
  segmented,
  attempt,
  confirmDialog,
  describeError,
  empty,
  dialog,
  toast,
  session,
  isStaff,
  kv,
} from "./kit.js";

const SEVERITIES = [
  "emergency",
  "alert",
  "critical",
  "error",
  "warning",
  "notice",
  "info",
  "debug",
];
const sevKind = (s) =>
  ["emergency", "alert", "critical", "error"].includes(s)
    ? "down"
    : s === "warning"
      ? "warn"
      : s === "notice"
        ? "info"
        : "";

export function historyPanel(ctx) {
  const root = h("div", { class: "stack" });
  const nav = h("div");
  const body = h("div");
  root.append(nav, body);
  let section = "snapshots";
  const liveEvents = [];
  const base = () => `/projects/${ctx.projectId()}`;
  const sections = { snapshots, faults, logs, live };
  const SECTION_LIST = [
    ["snapshots", "Snapshots"],
    ["faults", "Break something"],
    ["logs", "Device logs"],
    ["live", "Live activity"],
  ];

  function drawNav() {
    mount(
      nav,
      segmented(SECTION_LIST, section, (k) => {
        section = k;
        run();
      }),
    );
  }
  async function run() {
    mount(body, h("p", { class: "muted" }, "Loading…"));
    try {
      mount(body, await sections[section]());
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  // ---------------------------------------------------------------- snapshots
  async function snapshots() {
    const { snapshots: list } = await get(`${base()}/snapshots`);
    const sorted = [...list].sort((a, b) => b.createdAt - a.createdAt);
    const diffBox = h("div");
    return h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "row" },
        h(
          "p",
          { class: "muted grow" },
          "A snapshot stores the whole topology and every device configuration. Restore one to undo a mistake, or compare it with the network as it is now.",
        ),
        h(
          "button",
          {
            class: "btn primary sm",
            type: "button",
            onclick: async () => {
              if (
                await attempt(
                  () =>
                    post(`${base()}/snapshots`, {
                      label: `Snapshot ${new Date().toLocaleTimeString()}`,
                    }),
                  { ok: "Snapshot saved" },
                )
              )
                run();
            },
          },
          "Save snapshot now",
        ),
      ),
      sorted.length
        ? table(
            [
              { label: "Label", key: "label" },
              {
                label: "Saved",
                render: (s) => fmt.time(new Date(s.createdAt).toISOString()),
                key: "createdAt",
              },
              { label: "Devices", key: "devices" },
              {
                label: "",
                class: "right nowrap",
                sortable: false,
                render: (s) =>
                  h(
                    "div",
                    { class: "btn-row", style: { justifyContent: "flex-end" } },
                    h(
                      "button",
                      { class: "btn sm", type: "button", onclick: () => compare(s, diffBox) },
                      "Compare with now",
                    ),
                    h(
                      "button",
                      { class: "btn sm", type: "button", onclick: () => restore(s) },
                      "Restore",
                    ),
                    h(
                      "button",
                      { class: "btn sm danger", type: "button", onclick: () => remove(s) },
                      "Delete",
                    ),
                  ),
              },
            ],
            sorted,
            { dense: true },
          )
        : empty("No snapshots yet", "Save one before you try something risky."),
      diffBox,
    );
  }

  async function compare(s, box) {
    mount(box, h("p", { class: "muted" }, "Comparing…"));
    try {
      const d = await get(`${base()}/diff?from=${encodeURIComponent(s.id)}`);
      const none = !d.devices.length && !d.linksAdded.length && !d.linksRemoved.length;
      mount(
        box,
        h(
          "section",
          { class: "card" },
          h("div", { class: "card-h" }, h("h3", null, `"${s.label}" compared with now`)),
          h(
            "div",
            { class: "card-b stack" },
            none ? callout("good", "Nothing differs from this snapshot.") : null,
            d.devices.length
              ? h(
                  "div",
                  null,
                  h("h4", null, "Devices that differ"),
                  h(
                    "pre",
                    {
                      class: "mono",
                      style: {
                        background: "var(--paper-2)",
                        padding: "8px",
                        borderRadius: "6px",
                        maxHeight: "220px",
                        overflow: "auto",
                      },
                    },
                    d.devices
                      .map((x) => (typeof x === "string" ? x : JSON.stringify(x, null, 2)))
                      .join("\n"),
                  ),
                )
              : null,
            d.linksAdded.length
              ? h(
                  "div",
                  null,
                  h("h4", null, "Cables now (new or changed)"),
                  d.linksAdded.map((l) =>
                    h(
                      "div",
                      { class: "mono diff-add", style: { padding: "2px 6px" } },
                      `+ ${l.replace(/~/g, "  ")}`,
                    ),
                  ),
                )
              : null,
            d.linksRemoved.length
              ? h(
                  "div",
                  null,
                  h("h4", null, "Cables then (removed or changed)"),
                  d.linksRemoved.map((l) =>
                    h(
                      "div",
                      { class: "mono diff-del", style: { padding: "2px 6px" } },
                      `− ${l.replace(/~/g, "  ")}`,
                    ),
                  ),
                )
              : null,
          ),
        ),
      );
    } catch (e) {
      mount(box, callout("bad", describeError(e)));
    }
  }

  async function restore(s) {
    if (
      !(await confirmDialog(
        "Restore snapshot",
        `Replace the current network with "${s.label}"? Changes since then are lost unless you snapshot first.`,
        { confirmLabel: "Restore", danger: true },
      ))
    )
      return;
    if (
      await attempt(() => post(`${base()}/snapshots/${encodeURIComponent(s.id)}/restore`), {
        ok: "Snapshot restored",
      })
    ) {
      await ctx.refresh({ quiet: true });
      run();
    }
  }

  async function remove(s) {
    if (
      !(await confirmDialog("Delete snapshot", `Delete "${s.label}"?`, {
        confirmLabel: "Delete",
        danger: true,
      }))
    )
      return;
    if (
      (await attempt(() => del(`${base()}/snapshots/${encodeURIComponent(s.id)}`), {
        ok: "Snapshot deleted",
      })) !== undefined
    )
      run();
  }

  // ---------------------------------------------------------------- faults
  async function faults() {
    const { catalogue } = await import("./pages-home.js");
    const cat = await catalogue();
    const out = h("div");
    const type = field("Fault", {
      type: "select",
      options: cat.faults.map((f) => [f.id, f.title || f.id]),
    });
    const params = h("div", { class: "form-grid" });
    let inputs = {};
    const t = ctx.topology();
    const drawParams = () => {
      const f = cat.faults.find((x) => x.id === type.get());
      inputs = {};
      mount(
        params,
        f.params.map((p) => {
          const options =
            p === "device" || p === "host" || p === "server"
              ? Object.keys(t.devices)
              : p === "link"
                ? t.links.map((l) => l.id)
                : null;
          const fld = options
            ? field(p, { type: "select", options })
            : field(p, {
                placeholder:
                  p === "ifc"
                    ? "GigabitEthernet0/0"
                    : p === "ip" || p === "gw" || p === "value"
                      ? "192.168.1.1"
                      : "",
              });
          inputs[p] = fld;
          return fld.node;
        }),
      );
      out.replaceChildren(f.description ? h("p", { class: "hint" }, f.description) : "");
    };
    type.input.addEventListener("change", drawParams);
    drawParams();
    const show = (r) =>
      mount(
        out,
        callout(
          "warn",
          h("b", null, `${r.title}. `),
          r.symptom,
          r.hints?.length
            ? h("div", { class: "small", style: { marginTop: "4px" } }, `Hint: ${r.hints[0]}`)
            : null,
        ),
      );
    return h(
      "div",
      { class: "stack" },
      h(
        "p",
        { class: "muted" },
        "Practise troubleshooting on your own design: break it, then work out what is wrong from the symptom. Snapshot first if you want an easy way back.",
      ),
      h(
        "div",
        { class: "btn-row" },
        h(
          "button",
          {
            class: "btn primary",
            type: "button",
            onclick: async () => {
              const r = await attempt(() => post(`${base()}/faults/random`, {}));
              if (r) {
                show(r);
                await ctx.refresh({ quiet: true });
              }
            },
          },
          "Break something at random",
        ),
      ),
      h(
        "section",
        { class: "card" },
        h("div", { class: "card-h" }, h("h3", null, "Or choose the fault")),
        h(
          "div",
          { class: "card-b stack" },
          type.node,
          params,
          h(
            "div",
            { class: "btn-row" },
            h(
              "button",
              {
                class: "btn",
                type: "button",
                onclick: async () => {
                  const body = { type: type.get() };
                  for (const [k, f] of Object.entries(inputs)) {
                    const v = f.get();
                    body[k] =
                      ["len", "vlan", "hello", "pct", "area", "mtu"].includes(k) && v !== ""
                        ? Number(v)
                        : v;
                  }
                  const r = await attempt(() => post(`${base()}/faults`, body));
                  if (r) {
                    show(r);
                    await ctx.refresh({ quiet: true });
                  }
                },
              },
              "Inject this fault",
            ),
          ),
        ),
      ),
      out,
    );
  }

  // ---------------------------------------------------------------- logs
  async function logs() {
    const devs = Object.keys(ctx.topology().devices);
    const dev = field("Device", { type: "select", options: [["", "All devices"], ...devs] });
    const sev = field("At least this severe", {
      type: "select",
      value: "7",
      options: SEVERITIES.map((s, i) => [String(i), s]),
    });
    const out = h("div");
    const load = async () => {
      mount(out, h("p", { class: "muted" }, "Loading…"));
      try {
        const q = new URLSearchParams({ severity: sev.get() });
        if (dev.get()) q.set("device", dev.get());
        const { logs: entries } = await get(`${base()}/logs?${q}`);
        mount(
          out,
          entries.length
            ? table(
                [
                  { label: "Time", render: (e) => `+${(e.t / 1000).toFixed(1)} s`, key: "t" },
                  { label: "Device", key: "device" },
                  { label: "Severity", render: (e) => badge(e.severity, sevKind(e.severity)) },
                  { label: "Message", render: (e) => h("code", null, e.line) },
                ],
                entries,
                { dense: true },
              )
            : empty(
                "No log messages",
                "Devices log interface and protocol changes as they happen.",
              ),
        );
      } catch (e) {
        mount(out, callout("bad", describeError(e)));
      }
    };
    dev.input.addEventListener("change", load);
    sev.input.addEventListener("change", load);
    load();
    return h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "row", style: { alignItems: "end" } },
        h("div", null, dev.node),
        h("div", null, sev.node),
        h("button", { class: "btn sm", type: "button", onclick: load }, "Refresh"),
      ),
      out,
    );
  }

  // ---------------------------------------------------------------- live feed
  const liveBox = h("div");
  function drawLive() {
    mount(
      liveBox,
      liveEvents.length
        ? table(
            [
              { label: "When", render: (e) => new Date(e.ts).toLocaleTimeString() },
              { label: "What", render: (e) => badge(e.type) },
              {
                label: "Who",
                render: (e) => (e.data?.by === session.me.id ? "you" : e.data?.by || "unknown"),
              },
              {
                label: "Detail",
                render: (e) =>
                  h(
                    "span",
                    { class: "small muted" },
                    e.data?.summary || e.data?.device || e.data?.op || "",
                  ),
              },
            ],
            liveEvents,
            { dense: true },
          )
        : empty(
            "Waiting for activity",
            "Every change to this project, by you or by a trainer looking at it, shows up here as it happens.",
          ),
    );
  }
  async function live() {
    drawLive();
    return h(
      "div",
      { class: "stack" },
      h(
        "p",
        { class: "muted" },
        "Changes to this project arrive over a live connection. If a trainer edits your lab, you see it here and the canvas reloads.",
      ),
      liveBox,
    );
  }

  drawNav();
  run();
  return {
    node: root,
    onShow: run,
    pushLive(msg) {
      liveEvents.unshift(msg);
      liveEvents.length = Math.min(liveEvents.length, 100);
      if (section === "live") drawLive();
    },
  };
}
