// Captures dock: recorded packet captures with a display filter, packet bytes, protocol analysis, and pcap download or upload.
import {
  h,
  get,
  del,
  api,
  mount,
  field,
  badge,
  callout,
  table,
  fmt,
  tabs,
  kv,
  barList,
  attempt,
  download,
  confirmDialog,
  describeError,
  empty,
  debounce,
} from "./kit.js";

const FILTER_PRESETS = [
  "arp",
  "icmp",
  "tcp",
  "udp",
  "dns",
  "dhcp",
  "http",
  "!arp",
  "tcp.port==80",
  "vlan==10",
];

export function capturesPanel(ctx) {
  const root = h("div", { class: "split", style: { gridTemplateColumns: "300px 1fr" } });
  const listBox = h("div", { class: "stack" });
  const viewBox = h("div", { class: "stack" });
  root.append(listBox, viewBox);
  let captures = [];
  let selected = null;

  async function loadList() {
    try {
      captures = (await get(`/projects/${ctx.projectId()}/captures`)).captures;
    } catch (e) {
      mount(listBox, callout("bad", describeError(e)));
      return;
    }
    captures.sort((a, b) => b.createdAt - a.createdAt);
    const upload = h("input", {
      type: "file",
      accept: ".pcap,application/vnd.tcpdump.pcap",
      hidden: true,
      onchange: (e) => analyseUpload(e.target.files[0]),
    });
    mount(
      listBox,
      h(
        "div",
        { class: "btn-row" },
        upload,
        h(
          "button",
          { class: "btn sm", type: "button", onclick: () => upload.click() },
          "Analyse a .pcap file",
        ),
        h("button", { class: "btn sm", type: "button", onclick: loadList }, "Refresh"),
      ),
      captures.length
        ? table(
            [
              {
                label: "Capture",
                render: (c) =>
                  h(
                    "div",
                    null,
                    h("b", null, c.label),
                    h(
                      "div",
                      { class: "muted small" },
                      `${c.packets} packets, ${fmt.ago(new Date(c.createdAt).toISOString())}`,
                    ),
                  ),
              },
            ],
            captures,
            { onRow: (c) => open(c), selected: (c) => selected?.id === c.id },
          )
        : empty(
            "No captures yet",
            'Tick "Record a packet capture" when you send traffic. Each operation saves its own capture.',
          ),
    );
    if (!selected && captures.length) open(captures[0]);
    else if (selected && !captures.find((c) => c.id === selected.id)) {
      selected = null;
      mount(viewBox, empty("Select a capture"));
    }
  }

  async function analyseUpload(file) {
    if (!file) return;
    const res = await attempt(() =>
      api("/pcap/analyse", {
        method: "POST",
        body: file,
        headers: { "Content-Type": "application/octet-stream" },
      }),
    );
    if (!res) return;
    mount(
      viewBox,
      h(
        "div",
        { class: "stack" },
        callout(
          "",
          h("b", null, `Analysis of ${file.name}. `),
          "This file is not stored; only the analysis is shown.",
        ),
        analysisView(res),
      ),
    );
  }

  function open(c) {
    selected = c;
    // redraw selection highlight
    root
      .querySelectorAll("tbody tr")
      .forEach((tr, i) => tr.classList.toggle("sel", captures[i]?.id === c.id));
    const state = { tab: "packets", filter: "", offset: 0, picked: null };
    const body = h("div");
    const head = h(
      "div",
      { class: "row wrap" },
      h("h3", { class: "grow" }, c.label),
      h(
        "button",
        {
          class: "btn sm",
          type: "button",
          onclick: async () => {
            const res = await attempt(() =>
              api(`/projects/${ctx.projectId()}/captures/${encodeURIComponent(c.id)}/pcap`, {
                raw: true,
              }),
            );
            if (res)
              download(
                `${c.label.replace(/[^\w.-]+/g, "_")}.pcap`,
                await res.blob(),
                "application/vnd.tcpdump.pcap",
              );
          },
        },
        "Download .pcap",
      ),
      h(
        "button",
        {
          class: "btn sm danger",
          type: "button",
          onclick: async () => {
            if (
              !(await confirmDialog("Delete capture", `Delete "${c.label}"?`, {
                confirmLabel: "Delete",
                danger: true,
              }))
            )
              return;
            if (
              (await attempt(
                () => del(`/projects/${ctx.projectId()}/captures/${encodeURIComponent(c.id)}`),
                { ok: "Capture deleted" },
              )) !== undefined
            ) {
              selected = null;
              loadList();
            }
          },
        },
        "Delete",
      ),
    );
    const bar = tabs(
      [
        ["packets", "Packets"],
        ["analysis", "Analysis"],
      ],
      "packets",
      (k) => {
        state.tab = k;
        draw();
      },
    );
    const draw = () =>
      state.tab === "packets" ? packetsView(c, state, body) : analysisTab(c, body);
    mount(viewBox, head, bar, body);
    draw();
  }

  async function packetsView(c, state, body) {
    const filter = field("Display filter", {
      value: state.filter,
      placeholder: "e.g. icmp, ip.addr==192.168.10.11, tcp.port==80, dns || dhcp",
    });
    const results = h("div");
    const run = async () => {
      state.filter = filter.get();
      mount(results, h("p", { class: "muted" }, "Reading packets…"));
      try {
        const data = await get(
          `/projects/${ctx.projectId()}/captures/${encodeURIComponent(c.id)}/packets?limit=200&offset=${state.offset}&filter=${encodeURIComponent(state.filter)}`,
        );
        const pager = h(
          "div",
          { class: "row small" },
          h(
            "span",
            { class: "muted" },
            data.total
              ? `Showing ${state.offset + 1} to ${state.offset + data.packets.length} of ${data.total}`
              : "No packets match",
          ),
          h(
            "button",
            {
              class: "btn sm",
              type: "button",
              disabled: state.offset === 0,
              onclick: () => {
                state.offset = Math.max(0, state.offset - 200);
                run();
              },
            },
            "Previous",
          ),
          h(
            "button",
            {
              class: "btn sm",
              type: "button",
              disabled: state.offset + 200 >= data.total,
              onclick: () => {
                state.offset += 200;
                run();
              },
            },
            "Next",
          ),
        );
        const detail = h("div");
        mount(
          results,
          h(
            "div",
            { class: "stack" },
            pager,
            table(
              [
                { label: "No.", key: "no" },
                { label: "Time (ms)", render: (p) => p.t.toFixed(3), key: "t" },
                { label: "Captured at", key: "where" },
                { label: "Source", render: (p) => h("span", { class: "mono" }, p.src), key: "src" },
                {
                  label: "Destination",
                  render: (p) => h("span", { class: "mono" }, p.dst),
                  key: "dst",
                },
                {
                  label: "Protocol",
                  render: (p) =>
                    badge(
                      p.protocol,
                      p.protocol === "ARP" ? "warn" : p.protocol === "ICMP" ? "info" : "",
                    ),
                  key: "protocol",
                },
                { label: "Length", key: "length" },
                { label: "Info", render: (p) => p.info, key: "info" },
              ],
              data.packets,
              {
                dense: true,
                onRow: (p) => {
                  mount(detail, packetDetail(p));
                },
                empty: empty(
                  "No packets match this filter",
                  "Supported: arp, icmp, tcp, udp, dns, dhcp, http, ip.addr==, ip.src==, ip.dst==, eth.addr==, tcp.port==, udp.port==, vlan==, !, ||, &&.",
                ),
              },
            ),
            detail,
          ),
        );
      } catch (e) {
        mount(results, callout("bad", describeError(e)));
      }
    };
    filter.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        state.offset = 0;
        run();
      }
    });
    mount(
      body,
      h(
        "div",
        { class: "stack" },
        h(
          "div",
          { class: "row", style: { alignItems: "end" } },
          h("div", { class: "grow" }, filter.node),
          h(
            "button",
            {
              class: "btn primary",
              type: "button",
              onclick: () => {
                state.offset = 0;
                run();
              },
            },
            "Apply",
          ),
        ),
        h(
          "div",
          { class: "row wrap" },
          FILTER_PRESETS.map((p) =>
            h(
              "button",
              {
                class: "btn sm",
                type: "button",
                onclick: () => {
                  filter.set(p);
                  state.offset = 0;
                  run();
                },
              },
              p,
            ),
          ),
        ),
        results,
      ),
    );
    run();
  }

  function packetDetail(p) {
    const hex = p.hex || "";
    const lines = [];
    for (let i = 0; i < hex.length; i += 32) {
      const chunk = hex.slice(i, i + 32);
      const bytes = chunk.match(/.{1,2}/g) || [];
      const ascii = bytes
        .map((b) => {
          const n = parseInt(b, 16);
          return n >= 32 && n < 127 ? String.fromCharCode(n) : ".";
        })
        .join("");
      lines.push(
        `${(i / 2).toString(16).padStart(4, "0")}  ${bytes.join(" ").padEnd(47, " ")}  ${ascii}`,
      );
    }
    return h(
      "section",
      { class: "card" },
      h(
        "div",
        { class: "card-h" },
        h("h3", null, `Packet ${p.no}`),
        badge(p.protocol),
        p.vlan ? badge(`VLAN ${p.vlan}`, "info") : null,
      ),
      h(
        "div",
        { class: "card-b stack" },
        kv([
          ["Captured at", p.where],
          ["Time", `${p.t.toFixed(3)} ms`],
          ["Source", p.src],
          ["Destination", p.dst],
          ["Length", `${p.length} bytes`],
          ["Summary", p.info],
        ]),
        h(
          "div",
          null,
          h("h4", null, `First ${hex.length / 2} bytes`),
          h(
            "pre",
            {
              class: "mono",
              style: {
                background: "var(--paper-2)",
                padding: "8px",
                borderRadius: "6px",
                overflow: "auto",
              },
            },
            lines.join("\n"),
          ),
        ),
      ),
    );
  }

  async function analysisTab(c, body) {
    mount(body, h("p", { class: "muted" }, "Analysing…"));
    try {
      mount(
        body,
        analysisView(
          await get(`/projects/${ctx.projectId()}/captures/${encodeURIComponent(c.id)}/analysis`),
        ),
      );
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  function analysisView(a) {
    const sev = { error: "bad", warn: "warn", info: "info" };
    return h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "cols c3" },
        h(
          "div",
          { class: "card stat" },
          h("b", null, fmt.num(a.packets)),
          h("span", null, `packets, ${fmt.bytes(a.bytes)}`),
        ),
        h(
          "div",
          { class: "card stat" },
          h("b", null, `${fmt.num(a.durationMs, 1)} ms`),
          h("span", null, `${fmt.num(a.averageRateKbps, 1)} kbit/s average`),
        ),
        h(
          "div",
          { class: "card stat" },
          h("b", null, fmt.num(a.broadcastFrames)),
          h("span", null, "broadcast frames"),
        ),
      ),
      a.anomalies.length
        ? h(
            "section",
            { class: "card" },
            h(
              "div",
              { class: "card-h" },
              h("h3", null, "Things worth a look"),
              badge(String(a.anomalies.length), "warn"),
            ),
            h(
              "div",
              { class: "card-b" },
              table(
                [
                  { label: "Severity", render: (x) => badge(x.severity, sev[x.severity]) },
                  { label: "Type", render: (x) => h("code", null, x.type) },
                  { label: "Packet", render: (x) => x.packet ?? "" },
                  { label: "What happened", key: "note" },
                ],
                a.anomalies,
                { dense: true },
              ),
            ),
          )
        : callout("good", "Nothing unusual found in this capture."),
      h(
        "section",
        { class: "card" },
        h("div", { class: "card-h" }, h("h3", null, "Protocol hierarchy")),
        h(
          "div",
          { class: "card-b" },
          barList(
            a.hierarchy.map((x) => ({
              label: `${x.protocol} (${x.packets} pkts)`,
              value: x.percentBytes,
            })),
            { max: 100, unit: "%" },
          ),
        ),
      ),
      h(
        "section",
        { class: "card flat" },
        h("div", { class: "card-h" }, h("h3", null, "Conversations")),
        table(
          [
            { label: "Flow", render: (x) => h("code", null, x.flow) },
            { label: "Protocol", key: "protocol" },
            { label: "Packets", key: "packets" },
            { label: "Bytes", key: "bytes" },
            { label: "First", render: (x) => `${x.firstMs} ms` },
            { label: "Last", render: (x) => `${x.lastMs} ms` },
          ],
          a.conversations,
          { dense: true },
        ),
      ),
      a.arpTable.length
        ? h(
            "section",
            { class: "card flat" },
            h("div", { class: "card-h" }, h("h3", null, "ARP mappings seen")),
            table(
              [
                { label: "IP", render: (x) => h("code", null, x.ip) },
                {
                  label: "MAC addresses",
                  render: (x) => x.macs.map((m) => h("code", { style: { marginRight: "8px" } }, m)),
                },
                { label: "", render: (x) => (x.macs.length > 1 ? badge("conflict", "down") : "") },
              ],
              a.arpTable,
              { dense: true },
            ),
          )
        : null,
      a.dns.length
        ? h(
            "section",
            { class: "card flat" },
            h("div", { class: "card-h" }, h("h3", null, "DNS")),
            table(
              [
                { label: "Name", key: "name" },
                { label: "Type", key: "type" },
                {
                  label: "Answered",
                  render: (x) => badge(x.answered ? "yes" : "no", x.answered ? "up" : "down"),
                },
                { label: "Answers", render: (x) => (x.answers || []).join(", ") },
                { label: "Time", render: (x) => (x.rttMs === undefined ? "" : fmt.ms(x.rttMs)) },
              ],
              a.dns,
              { dense: true },
            ),
          )
        : null,
      a.dhcp.length
        ? h(
            "section",
            { class: "card flat" },
            h("div", { class: "card-h" }, h("h3", null, "DHCP")),
            table(
              [
                { label: "Packet", key: "packet" },
                { label: "Message", key: "msgType" },
                { label: "Offered address", render: (x) => x.yiaddr || "" },
                { label: "Client", render: (x) => h("code", null, x.chaddr) },
              ],
              a.dhcp,
              { dense: true },
            ),
          )
        : null,
    );
  }

  ctx.on(
    debounce((t) => {
      if (t === "project") loadList();
    }, 400),
  );
  loadList();
  mount(viewBox, empty("Select a capture"));
  return { node: root, onShow: loadList };
}
