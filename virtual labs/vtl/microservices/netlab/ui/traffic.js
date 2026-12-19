// "Send traffic" dock: ping, traceroute, TCP, DNS, DHCP and two layer 2 attack demonstrations, with a trace viewer that replays packets on the canvas.
import {
  h,
  post,
  get,
  mount,
  field,
  attempt,
  badge,
  callout,
  kv,
  table,
  fmt,
  segmented,
  describeError,
  confirmDialog,
  toast,
  barList,
  card,
} from "./kit.js";
import { ntoa, isHost, KIND_LABEL } from "./netutil.js";
import { remember, historyView, entriesFor } from "./history-panel.js";

const OPS = [
  ["ping", "Ping"],
  ["traceroute", "Traceroute"],
  ["tcp", "TCP connect"],
  ["dns", "DNS lookup"],
  ["dhcp", "DHCP request"],
  ["arp-announce", "ARP spoof"],
  ["mac-flood", "MAC flood"],
];

export function trafficPanel(ctx) {
  const root = h("div", {
    class: "cols c2",
    style: { gridTemplateColumns: "340px 1fr", alignItems: "start" },
  });
  const formBox = h("div", { class: "stack" });
  const resultBox = h(
    "div",
    { class: "stack" },
    h(
      "p",
      { class: "muted" },
      "Pick an operation and press Send. The result, every frame the simulator moved, and a replay of the packets appear here.",
    ),
  );
  root.append(formBox, resultBox);
  let kind = "ping";
  let running = false;

  const devices = () => Object.values(ctx.topology().devices);
  const sources = () =>
    devices().filter(
      (d) => isHost(d) || d.kind === "router" || d.kind === "firewall" || d.kind === "l3switch",
    );
  const addressBook = () => {
    const out = [];
    for (const d of devices())
      for (const i of Object.values(d.interfaces))
        if (i.ip !== null && i.ip !== undefined && !i.shutdown)
          out.push({ dev: d.id, ifc: i.name, ip: ntoa(i.ip) });
    return out;
  };

  function drawForm() {
    const book = addressBook();
    const list = h(
      "datalist",
      { id: "netlab-addrs" },
      book.map((a) => h("option", { value: a.ip }, `${a.dev} ${a.ifc}`)),
    );
    const initialFrom =
      ctx.selection()?.type === "device" && ctx.topology().devices[ctx.selection().id]
        ? ctx.selection().id
        : sources()[0]?.id;
    const from = field(
      kind === "dhcp" || kind === "arp-announce" || kind === "mac-flood" ? "Host" : "From",
      {
        type: "select",
        value: initialFrom,
        options: (kind === "dhcp" || kind === "arp-announce" || kind === "mac-flood"
          ? devices().filter(isHost)
          : sources()
        ).map((d) => [d.id, `${d.id} (${KIND_LABEL[d.kind]})`]),
      },
    );
    const to = field("To (address or name)", { placeholder: "e.g. 192.168.20.50 or www.lab.test" });
    to.input.setAttribute("list", "netlab-addrs");
    const capture = field("Record a packet capture", {
      type: "checkbox",
      value: true,
      hint: "Open it later in Captures",
    });
    const fields = { from };
    const body = h("div", { class: "form-stack" });
    body.append(from.node);
    const add = (key, f) => {
      fields[key] = f;
      body.append(f.node);
    };
    if (kind === "ping") {
      add("to", to);
      body.append(h("div", { class: "form-grid" }));
      const grid = body.lastChild;
      for (const [k, f] of [
        ["count", field("Count", { type: "number", value: 4, min: 1, max: 100 })],
        ["size", field("Size (bytes)", { type: "number", value: 56, min: 0, max: 18000 })],
        ["ttl", field("TTL", { type: "number", value: 64, min: 1, max: 255 })],
      ]) {
        fields[k] = f;
        grid.append(f.node);
      }
      add(
        "df",
        field("Set the do-not-fragment bit", { type: "checkbox", hint: "Shows MTU problems" }),
      );
    } else if (kind === "traceroute") {
      add("to", to);
      add("maxHops", field("Maximum hops", { type: "number", value: 16, min: 1, max: 40 }));
    } else if (kind === "tcp") {
      add("to", to);
      add("port", field("Port", { type: "number", value: 80, min: 1, max: 65535 }));
      add("http", field("Send an HTTP GET after connecting", { type: "checkbox", value: true }));
    } else if (kind === "dns") {
      add("name", field("Name to resolve", { value: "example.com" }));
      add(
        "type",
        field("Record type", {
          type: "select",
          options: ["A", "AAAA", "CNAME", "MX", "NS", "PTR", "TXT"],
        }),
      );
      add(
        "server",
        field("Ask this server (optional)", { placeholder: "defaults to the host DNS setting" }),
      );
      fields.server.input.setAttribute("list", "netlab-addrs");
    } else if (kind === "dhcp") {
      add("release", field("Release the current lease instead", { type: "checkbox" }));
    } else if (kind === "arp-announce") {
      add(
        "claim",
        field("Address to claim", { placeholder: "the gateway, for example 192.168.10.1" }),
      );
      fields.claim.input.setAttribute("list", "netlab-addrs");
      body.append(
        h(
          "p",
          { class: "hint" },
          "The host announces that this address belongs to its own MAC. Dynamic ARP inspection on the switch blocks it.",
        ),
      );
    } else if (kind === "mac-flood") {
      add("count", field("Forged frames", { type: "number", value: 50, min: 1, max: 500 }));
      body.append(
        h(
          "p",
          { class: "hint" },
          "Fills the switch MAC table with random source addresses. Port security on the access port stops it.",
        ),
      );
    }
    if (kind !== "dhcp") body.append(capture.node);

    const send = h(
      "button",
      {
        class: "btn primary",
        type: "button",
        disabled: running,
        onclick: () => submit(fields, capture),
      },
      running ? "Running…" : "Send",
    );
    const past = h(
      "button",
      { class: "btn", type: "button", onclick: showHistory },
      `History (${entriesFor(ctx.projectId()).length})`,
    );
    mount(
      formBox,
      h(
        "div",
        { class: "card" },
        h(
          "div",
          { class: "card-b stack" },
          segmented(OPS, kind, (k) => {
            kind = k;
            drawForm();
          }),
          list,
          body,
          h("div", { class: "btn-row" }, send, past),
        ),
      ),
    );
  }

  function showHistory() {
    mount(
      resultBox,
      card(
        "Earlier results",
        historyView(ctx.projectId(), {
          onOpen: (entry) => {
            kind = entry.kind;
            drawForm();
            drawResult(entry.response, entry.body);
            ctx.setLastTrace(entry.response.trace);
          },
          onClear: () => {
            drawForm();
            showHistory();
          },
        }),
      ),
    );
  }

  async function submit(f, capture) {
    const body = {};
    for (const [k, field_] of Object.entries(f)) {
      const v = field_.get();
      if (v === "" || v === null) continue;
      body[k] = v;
    }
    if (kind === "dhcp") body.host = body.from;
    if (kind === "arp-announce" || kind === "mac-flood") body.host = body.from;
    if (
      kind !== "dhcp" &&
      kind !== "arp-announce" &&
      kind !== "mac-flood" &&
      !body.to &&
      kind !== "dns"
    ) {
      toast("Enter a destination address or name.", "err");
      return;
    }
    if (kind === "arp-announce" && !body.claim) {
      toast("Enter the address to claim.", "err");
      return;
    }
    if (kind === "dhcp") {
      const dev = ctx.topology().devices[body.host];
      const nic = dev.interfaces.Ethernet0;
      if (!dev.host?.dhcpClient && nic?.ip !== null && !body.release) {
        const ok = await confirmDialog(
          "This host has a static address",
          `${dev.id} uses ${ntoa(nic.ip)}, set by hand. A DHCP request that gets no answer clears the prefix length and leaves the project unable to open. NETLAB will save a snapshot first so you can restore it. Continue?`,
          { confirmLabel: "Snapshot and send", danger: true },
        );
        if (!ok) return;
        const snap = await attempt(() =>
          post(`/projects/${ctx.projectId()}/snapshots`, { label: `Before DHCP on ${dev.id}` }),
        );
        if (!snap) return;
      }
    }
    if (capture.get() && kind !== "dhcp") body.capture = true;
    delete body.from;
    delete body.http_;
    if (kind !== "dhcp" && kind !== "arp-announce" && kind !== "mac-flood")
      body.from = f.from.get();
    running = true;
    drawForm();
    mount(resultBox, h("p", { class: "muted" }, "Simulating…"));
    try {
      const res = await post(`/projects/${ctx.projectId()}/ops/${kind}`, body);
      remember(ctx.projectId(), kind, body, res);
      drawResult(res, body);
      ctx.setLastTrace(res.trace);
      ctx.refresh({ quiet: true }).catch(() => {});
    } catch (e) {
      mount(resultBox, callout("bad", h("b", null, "The operation failed. "), describeError(e)));
    } finally {
      running = false;
      drawForm();
    }
  }

  // ---------------------------------------------------------------- results
  function drawResult(res, body) {
    const r = res.result;
    const box = h("div", { class: "stack" });
    if (kind === "ping") box.append(pingResult(r, res.text));
    else if (kind === "traceroute") box.append(tracerouteResult(r));
    else if (kind === "tcp") box.append(tcpResult(r));
    else if (kind === "dns") box.append(dnsResult(r));
    else if (kind === "dhcp") box.append(dhcpResult(r));
    else box.append(attackResult(r));
    if (res.capture)
      box.append(
        callout(
          "",
          h("b", null, "Capture saved. "),
          `${res.capture.packets} packets, ${fmt.bytes(res.capture.bytes)}. `,
          h(
            "button",
            { class: "btn sm", type: "button", onclick: () => ctx.openTab("captures") },
            "Open captures",
          ),
        ),
      );
    box.append(traceViewer(res));
    mount(resultBox, box);
  }

  function pingResult(r, text) {
    const s = r.stats;
    const ok = s.received > 0;
    return h(
      "div",
      { class: "stack" },
      callout(
        ok && s.lossPct === 0 ? "good" : ok ? "warn" : "bad",
        h("b", null, ok ? `${s.received} of ${s.sent} replies` : "No replies. "),
        ok ? `, ${s.lossPct}% loss, average ${fmt.ms(s.avgMs)}` : ` ${r.diagnosis || ""}`,
      ),
      ok && r.diagnosis ? callout("", r.diagnosis) : null,
      h(
        "div",
        { class: "cols c3" },
        h("div", { class: "card stat" }, h("b", null, fmt.ms(s.minMs)), h("span", null, "fastest")),
        h("div", { class: "card stat" }, h("b", null, fmt.ms(s.avgMs)), h("span", null, "average")),
        h("div", { class: "card stat" }, h("b", null, fmt.ms(s.maxMs)), h("span", null, "slowest")),
      ),
      table(
        [
          { label: "Seq", key: "seq" },
          { label: "Result", render: (x) => badge(x.status, x.status === "reply" ? "up" : "down") },
          { label: "From", render: (x) => x.from || "–" },
          { label: "Time", render: (x) => fmt.ms(x.rttMs) },
          { label: "TTL", render: (x) => x.ttl ?? "–" },
          { label: "Message", render: (x) => x.error || "" },
        ],
        r.results,
        { dense: true },
      ),
      text
        ? h(
            "details",
            null,
            h("summary", { class: "small muted" }, "Show as terminal output"),
            h(
              "pre",
              {
                class: "mono",
                style: {
                  background: "var(--paper-2)",
                  padding: "8px",
                  borderRadius: "6px",
                  marginTop: "6px",
                },
              },
              text,
            ),
          )
        : null,
    );
  }

  function tracerouteResult(r) {
    return h(
      "div",
      { class: "stack" },
      callout(
        r.reached ? "good" : "bad",
        h(
          "b",
          null,
          r.reached
            ? `Reached ${r.target.ip} in ${r.hopCount ?? r.hops.length} hops. `
            : `Did not reach ${r.target.ip}. `,
        ),
        r.reached
          ? ""
          : "The probes stopped getting answers. Compare the last responding hop with your routing tables.",
      ),
      table(
        [
          { label: "Hop", key: "hop" },
          { label: "Device", render: (x) => x.name || "*" },
          { label: "Address", render: (x) => x.address || "*" },
          {
            label: "Round trip",
            render: (x) => x.rttMs.map((m) => (m === null ? "*" : fmt.ms(m))).join("  "),
          },
          {
            label: "Result",
            render: (x) =>
              badge(x.status, x.status === "reached" ? "up" : x.status === "hop" ? "info" : "down"),
          },
        ],
        r.hops,
        { dense: true },
      ),
    );
  }

  function tcpResult(r) {
    const open = r.state === "established";
    return h(
      "div",
      { class: "stack" },
      callout(
        open ? "good" : "bad",
        h(
          "b",
          null,
          open
            ? `Connected to ${r.target.ip}:${r.port} `
            : `Could not connect to ${r.target.ip}:${r.port}. `,
        ),
        open ? `in ${fmt.ms(r.rttMs)}.` : `State: ${r.state}. ${r.error || ""}`,
      ),
      r.http
        ? callout(
            r.http.status < 400 ? "good" : "warn",
            h("b", null, `HTTP ${r.http.status}`),
            `, ${r.http.bytes} bytes in ${fmt.ms(r.http.totalMs)}`,
            h("pre", { class: "mono", style: { marginTop: "6px" } }, r.http.body || ""),
          )
        : null,
      table(
        [
          { label: "Time", render: (e) => fmt.ms(e.t) },
          { label: "Event", key: "msg" },
        ],
        r.events,
        { dense: true },
      ),
    );
  }

  function dnsResult(r) {
    const good = r.status === "ok" || r.addresses?.length;
    return h(
      "div",
      { class: "stack" },
      callout(
        good ? "good" : "bad",
        h("b", null, good ? `${r.name} resolved. ` : `${r.name} did not resolve. `),
        `Status: ${r.status}${r.rcode ? `, response code ${r.rcode}` : ""}.`,
      ),
      kv([
        ["Record type", r.type],
        [
          "Server asked",
          r.server ? (typeof r.server === "number" ? ntoa(r.server) : r.server) : "none configured",
        ],
        ["Answers", (r.addresses || []).join(", ") || "none"],
        ["Round trip", r.rttMs === null ? null : fmt.ms(r.rttMs)],
        ["Attempts", r.attempts],
      ]),
    );
  }

  function dhcpResult(r) {
    const lease = r.lease;
    return h(
      "div",
      { class: "stack" },
      callout(
        lease ? "good" : "bad",
        h("b", null, lease ? "Lease obtained. " : "No lease. "),
        `Result: ${r.status}.`,
      ),
      lease
        ? kv(
            Object.entries(lease).map(([k, v]) => [
              k,
              Array.isArray(v)
                ? v.map((x) => (typeof x === "number" && x > 65535 ? ntoa(x) : x)).join(", ")
                : typeof v === "number" &&
                    v > 65535 &&
                    /ip|gateway|server|router|address|dns/i.test(k)
                  ? ntoa(v)
                  : v,
            ]),
          )
        : null,
      table(
        [
          { label: "Time", render: (e) => fmt.ms(e.t) },
          { label: "Event", key: "msg" },
        ],
        r.timeline || [],
        { dense: true },
      ),
    );
  }

  function attackResult(r) {
    const entries = Object.entries(r).filter(([k]) => k !== "outcome" && typeof r[k] !== "object");
    return h(
      "div",
      { class: "stack" },
      callout(
        /blocked|stopped|err-disabled|inspection/i.test(r.outcome || "") ? "good" : "warn",
        h("b", null, "Outcome: "),
        r.outcome,
      ),
      r.poisonedCaches?.length
        ? table(
            [
              { label: "Device", key: "device" },
              { label: "Was", render: (c) => c.previous || "no entry" },
              { label: "Now", render: (c) => h("code", null, c.now) },
            ],
            r.poisonedCaches,
            { dense: true },
          )
        : null,
      r.blockedBy?.length ? callout("good", `Blocked by: ${r.blockedBy.join(", ")}`) : null,
      kv(entries.map(([k, v]) => [k, String(v)])),
    );
  }

  // ---------------------------------------------------------------- trace viewer
  function traceViewer(res) {
    const trace = res.trace || [];
    const sum = res.summary;
    const box = h("section", { class: "card" });
    if (!trace.length) {
      box.append(
        h("div", { class: "card-h" }, h("h3", null, "Frame trace")),
        h(
          "div",
          { class: "card-b muted" },
          "This operation moved no frames, so there is nothing to replay. That usually means the sender had nowhere to send: check its address, gateway and cable.",
        ),
      );
      return box;
    }
    const t0 = trace[0].t;
    const state = { kind: "all", dev: "all", cur: -1, speed: 1 };
    const list = h("div", { class: "timeline", style: { maxHeight: "260px", overflow: "auto" } });
    const kinds = Object.keys(sum.traceKinds);
    const devs = [...new Set(trace.map((e) => e.dev))];

    const drawList = () => {
      const rows = trace
        .map((e, i) => ({ e, i }))
        .filter(
          ({ e }) =>
            (state.kind === "all" || e.kind === state.kind) &&
            (state.dev === "all" || e.dev === state.dev),
        );
      mount(
        list,
        rows.length
          ? rows.slice(0, 400).map(({ e, i }) =>
              h(
                "div",
                {
                  class: `ev ${e.kind === "drop" ? "drop" : e.kind === "local" ? "deliver" : ""} ${i === state.cur ? "cur" : ""}`,
                  dataset: { i },
                },
                h("span", { class: "mono muted small" }, `+${(e.t - t0).toFixed(2)} ms `),
                h("b", null, e.dev),
                e.ifc ? h("span", { class: "mono muted small" }, ` ${e.ifc}`) : null,
                " ",
                badge(e.kind, e.kind === "drop" ? "down" : e.kind === "local" ? "up" : ""),
                h("div", { class: "small" }, e.msg),
              ),
            )
          : [h("p", { class: "muted" }, "No events match.")],
      );
      if (rows.length > 400)
        list.append(
          h("p", { class: "muted small" }, `Showing the first 400 of ${rows.length} events.`),
        );
    };

    const kindSel = field("Event type", {
      type: "select",
      options: [["all", "All"], ...kinds.map((k) => [k, `${k} (${sum.traceKinds[k]})`])],
    });
    kindSel.input.addEventListener("change", () => {
      state.kind = kindSel.get();
      drawList();
    });
    const devSel = field("Device", { type: "select", options: [["all", "All"], ...devs] });
    devSel.input.addEventListener("change", () => {
      state.dev = devSel.get();
      drawList();
    });
    const playBtn = h(
      "button",
      {
        class: "btn sm primary",
        type: "button",
        onclick: () => {
          ctx.canvas.play(trace, {
            speed: state.speed,
            onStep: (i) => {
              state.cur = i;
              drawList();
              const el = list.querySelector(`[data-i="${i}"]`);
              if (el) el.scrollIntoView({ block: "nearest" });
            },
            onDone: () => {
              state.cur = -1;
              drawList();
            },
          });
        },
      },
      "Replay on canvas",
    );
    const stopBtn = h(
      "button",
      {
        class: "btn sm",
        type: "button",
        onclick: () => {
          ctx.canvas.stop();
          state.cur = -1;
          drawList();
        },
      },
      "Stop",
    );
    const speedSel = field("Speed", {
      type: "select",
      value: "1",
      options: [
        ["0.5", "Slow"],
        ["1", "Normal"],
        ["2", "Fast"],
        ["4", "Very fast"],
      ],
    });
    speedSel.input.addEventListener("change", () => {
      state.speed = Number(speedSel.get());
    });

    box.append(
      h(
        "div",
        { class: "card-h" },
        h("h3", null, "Frame trace"),
        badge(`${sum.events} events`),
        badge(`${sum.framesSent} frames sent`),
        sum.framesDropped ? badge(`${sum.framesDropped} dropped`, "down") : null,
        sum.floods ? badge(`${sum.floods} floods`, "warn") : null,
        sum.loops?.length ? badge("forwarding loop", "down") : null,
      ),
      h(
        "div",
        { class: "card-b stack" },
        sum.aborted ? callout("bad", `The simulation stopped early: ${sum.aborted}`) : null,
        res.traceTruncated
          ? callout("warn", "The trace was truncated. The earliest events are shown.")
          : null,
        h(
          "div",
          { class: "row wrap", style: { alignItems: "end" } },
          kindSel.node,
          devSel.node,
          speedSel.node,
          playBtn,
          stopBtn,
        ),
        barList(
          kinds.map((k) => ({
            label: k,
            value: sum.traceKinds[k],
            kind: k === "drop" ? "bad" : "",
          })),
        ),
        list,
      ),
    );
    drawList();
    return box;
  }

  ctx.on((type) => {
    if (type === "project" && !running) {
      /* keep form device lists current */
    }
  });
  drawForm();
  return {
    node: root,
    onShow: () => drawForm(),
    destroy: () => ctx.canvas.stop(),
  };
}
