// Documentation dock: inventory, cable schedule, IP plan and VLAN plan computed from the live topology,
// plus the service's as-built document, with downloads for every export the service offers.
import {
  h,
  api,
  mount,
  segmented,
  table,
  badge,
  callout,
  empty,
  fmt,
  attempt,
  download,
  describeError,
  card,
  kv,
} from "./kit.js";
import {
  ntoa,
  cidr,
  shortIf,
  networkOf,
  maskText,
  KIND_LABEL,
  isHost,
  isSwitch,
  physicalInterfaces,
  linksOf,
} from "./netutil.js";
import { renderMarkdown } from "./markdown.js";

const SECTIONS = [
  ["inventory", "Inventory"],
  ["cables", "Cable schedule"],
  ["ip", "IP plan"],
  ["vlan", "VLAN plan"],
  ["asbuilt", "As-built document"],
];

const DOWNLOADS = [
  ["inventory", "Inventory (CSV)"],
  ["cables", "Cable schedule (CSV)"],
  ["ip-plan", "IP plan (CSV)"],
  ["vlans", "VLAN plan (CSV)"],
  ["documentation", "As-built (Markdown)"],
];

export function docsPanel(ctx) {
  const root = h("div", { class: "stack" });
  const nav = h("div");
  const body = h("div");
  root.append(nav, body);
  let section = "inventory";

  const topology = () => ctx.topology();

  function drawNav() {
    mount(
      nav,
      h(
        "div",
        { class: "row wrap" },
        segmented(SECTIONS, section, (key) => {
          section = key;
          draw();
        }),
        h("span", { class: "grow" }),
        h(
          "select",
          {
            class: "btn sm",
            style: { width: "auto" },
            "aria-label": "Download",
            onchange: async (event) => {
              const what = event.target.value;
              event.target.value = "";
              if (!what) return;
              const res = await attempt(() =>
                api(`/projects/${ctx.projectId()}/export/${what}`, { raw: true }),
              );
              if (!res) return;
              const header = res.headers.get("Content-Disposition") || "";
              const name = (header.match(/filename="([^"]+)"/) || [])[1] || `${what}.txt`;
              download(name, await res.blob());
            },
          },
          h("option", { value: "" }, "Download…"),
          DOWNLOADS.map(([key, label]) => h("option", { value: key }, label)),
        ),
      ),
    );
  }

  function draw() {
    drawNav();
    ({ inventory, cables, ip, vlan, asbuilt })[section]();
  }

  // ---------------------------------------------------------------- inventory
  function inventory() {
    const t = topology();
    const devices = Object.values(t.devices);
    if (!devices.length) {
      mount(body, empty("No devices yet", "Place a device on the canvas and it appears here."));
      return;
    }
    const rows = devices.map((d) => {
      const physical = physicalInterfaces(d);
      const cabled = linksOf(t, d.id).length;
      const addressed = Object.values(d.interfaces).filter(
        (i) => i.ip !== null && i.ip !== undefined,
      );
      return { d, physical: physical.length, cabled, addressed };
    });
    mount(
      body,
      h(
        "div",
        { class: "stack" },
        h(
          "div",
          { class: "row wrap" },
          ...Object.entries(countKinds(devices)).map(([kind, n]) =>
            badge(`${n} ${KIND_LABEL[kind] || kind}${n === 1 ? "" : "s"}`),
          ),
        ),
        card(
          null,
          table(
            [
              {
                label: "Device",
                render: (r) =>
                  h(
                    "a",
                    {
                      href: "#",
                      onclick: (e) => {
                        e.preventDefault();
                        ctx.select({ type: "device", id: r.d.id });
                      },
                    },
                    h("b", null, r.d.id),
                  ),
                sort: (r) => r.d.id,
              },
              {
                label: "Type",
                render: (r) => KIND_LABEL[r.d.kind] || r.d.kind,
                sort: (r) => r.d.kind,
              },
              { label: "Hostname", render: (r) => r.d.hostname },
              {
                label: "Ports used",
                render: (r) => `${r.cabled} of ${r.physical}`,
                sort: (r) => r.cabled,
              },
              {
                label: "Addresses",
                render: (r) =>
                  r.addressed.length
                    ? h(
                        "div",
                        { class: "mono small" },
                        r.addressed.map((i) =>
                          h("div", null, `${shortIf(i.name)}  ${cidr(i.ip, i.len)}`),
                        ),
                      )
                    : h("span", { class: "muted" }, "none"),
                sortable: false,
              },
              { label: "Services", render: (r) => serviceSummary(r.d), sortable: false },
            ],
            rows,
            { dense: true },
          ),
          { flat: true },
        ),
      ),
    );
  }

  const countKinds = (devices) =>
    devices.reduce((acc, d) => {
      acc[d.kind] = (acc[d.kind] || 0) + 1;
      return acc;
    }, {});

  function serviceSummary(d) {
    const parts = [];
    if (d.ospf) parts.push("OSPF");
    if (d.rip) parts.push("RIP");
    if (d.nat?.rules?.length) parts.push("NAT");
    if (d.dhcp?.pools?.length) parts.push("DHCP server");
    if (d.dnsServer?.enabled) parts.push("DNS server");
    if (d.acls && Object.keys(d.acls).length)
      parts.push(`${Object.keys(d.acls).length} ACL${Object.keys(d.acls).length === 1 ? "" : "s"}`);
    if (isHost(d) && d.services?.length)
      parts.push(d.services.map((s) => `${s.proto}/${s.port}`).join(", "));
    return parts.length ? parts.join(", ") : h("span", { class: "muted" }, "–");
  }

  // ---------------------------------------------------------------- cables
  function cables() {
    const t = topology();
    if (!t.links.length) {
      mount(body, empty("No cables yet"));
      return;
    }
    mount(
      body,
      card(
        null,
        table(
          [
            {
              label: "Cable",
              render: (l) =>
                h(
                  "a",
                  {
                    href: "#",
                    onclick: (e) => {
                      e.preventDefault();
                      ctx.select({ type: "link", id: l.id });
                    },
                  },
                  l.id,
                ),
              key: "id",
            },
            { label: "End A", render: (l) => endLabel(l.a), sort: (l) => `${l.a.dev} ${l.a.ifc}` },
            { label: "End B", render: (l) => endLabel(l.b), sort: (l) => `${l.b.dev} ${l.b.ifc}` },
            { label: "State", render: (l) => linkState(t, l), sortable: false },
            { label: "Speed", render: (l) => speedText(t, l), sortable: false },
            {
              label: "Capacity",
              render: (l) => fmt.mbps(l.bandwidthMbps),
              sort: (l) => l.bandwidthMbps,
            },
            { label: "Delay", render: (l) => `${l.delayMs} ms`, sort: (l) => l.delayMs },
            {
              label: "Loss",
              render: (l) => (l.lossPct ? h("span", { class: "warnc" }, `${l.lossPct}%`) : "0%"),
              sort: (l) => l.lossPct,
            },
          ],
          t.links,
          { dense: true },
        ),
        { flat: true },
      ),
    );
  }

  const endLabel = (e) => h("span", { class: "mono" }, `${e.dev} ${shortIf(e.ifc)}`);

  function linkState(t, l) {
    const a = t.devices[l.a.dev]?.interfaces[l.a.ifc];
    const b = t.devices[l.b.dev]?.interfaces[l.b.ifc];
    if (!l.up) return badge("cable pulled", "down");
    if (a?.shutdown || b?.shutdown) return badge("port shut down", "warn");
    return badge("up", "up");
  }

  function speedText(t, l) {
    const a = t.devices[l.a.dev]?.interfaces[l.a.ifc];
    const b = t.devices[l.b.dev]?.interfaces[l.b.ifc];
    if (!a || !b) return "";
    if (a.speedMbps === b.speedMbps) return `${a.speedMbps} Mb/s`;
    return h(
      "span",
      { class: "bad", title: "Mismatched port speeds degrade or drop the link" },
      `${a.speedMbps} vs ${b.speedMbps} Mb/s`,
    );
  }

  // ---------------------------------------------------------------- IP plan
  function ip() {
    const t = topology();
    const rows = [];
    for (const d of Object.values(t.devices)) {
      for (const i of Object.values(d.interfaces)) {
        if (i.ip === null || i.ip === undefined) continue;
        rows.push({
          device: d.id,
          kind: d.kind,
          ifc: i.name,
          ip: i.ip,
          len: i.len,
          network: networkOf(i.ip, i.len),
          shut: !!i.shutdown,
        });
      }
    }
    if (!rows.length) {
      mount(
        body,
        empty(
          "No addresses assigned",
          "Give an interface or a host an IP address and it appears here.",
        ),
      );
      return;
    }
    const seen = new Map();
    for (const r of rows) seen.set(r.ip, [...(seen.get(r.ip) || []), r]);
    const duplicates = [...seen.values()].filter((list) => list.length > 1);
    const subnets = new Map();
    for (const r of rows) {
      const key = `${r.network}/${r.len}`;
      if (!subnets.has(key)) subnets.set(key, { network: r.network, len: r.len, members: [] });
      subnets.get(key).members.push(r);
    }
    mount(
      body,
      h(
        "div",
        { class: "stack" },
        duplicates.length
          ? callout(
              "bad",
              h("b", null, "Duplicate addresses. "),
              duplicates
                .map(
                  (list) =>
                    `${ntoa(list[0].ip)} is on ${list.map((r) => `${r.device} ${shortIf(r.ifc)}`).join(" and ")}`,
                )
                .join("; "),
            )
          : callout("good", "No address is used twice."),
        card(
          "Subnets",
          table(
            [
              {
                label: "Network",
                render: (s) => h("code", null, `${ntoa(s.network)}/${s.len}`),
                sort: (s) => s.network,
              },
              { label: "Mask", render: (s) => maskText(s.len) },
              {
                label: "Usable hosts",
                render: (s) => fmt.num(Math.max(0, 2 ** (32 - s.len) - 2)),
                sort: (s) => 2 ** (32 - s.len),
              },
              {
                label: "Addresses in use",
                render: (s) => s.members.length,
                sort: (s) => s.members.length,
              },
              {
                label: "Members",
                render: (s) =>
                  h(
                    "span",
                    { class: "small mono" },
                    s.members.map((m) => `${m.device} ${ntoa(m.ip)}`).join(", "),
                  ),
                sortable: false,
              },
            ],
            [...subnets.values()],
            { dense: true },
          ),
          { flat: true },
        ),
        card(
          "Every address",
          table(
            [
              { label: "Device", render: (r) => h("b", null, r.device), key: "device" },
              { label: "Interface", render: (r) => shortIf(r.ifc) },
              {
                label: "Address",
                render: (r) => h("code", null, cidr(r.ip, r.len)),
                sort: (r) => r.ip,
              },
              { label: "Network", render: (r) => `${ntoa(r.network)}/${r.len}` },
              {
                label: "Status",
                render: (r) => (r.shut ? badge("shut down", "warn") : badge("enabled", "up")),
              },
            ],
            rows,
            { dense: true },
          ),
          { flat: true },
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- VLAN plan
  function vlan() {
    const t = topology();
    const switches = Object.values(t.devices).filter(isSwitch);
    if (!switches.length) {
      mount(body, empty("No switches", "VLANs are configured on switches."));
      return;
    }
    mount(
      body,
      h(
        "div",
        { class: "stack" },
        switches.map((sw) => {
          const names = Object.entries(sw.vlans || {}).map(([id, v]) => ({
            id: Number(id),
            name: v.name,
          }));
          const ports = Object.values(sw.interfaces).filter(
            (i) => i.mode && !/^Vlan|^Loopback/.test(i.name),
          );
          const access = new Map();
          const trunks = [];
          for (const p of ports) {
            if (p.mode === "trunk") trunks.push(p);
            else if (p.mode === "access")
              access.set(p.accessVlan, [...(access.get(p.accessVlan) || []), p]);
          }
          const ids = [...new Set([...names.map((n) => n.id), ...access.keys()])].sort(
            (a, b) => a - b,
          );
          const svis = Object.values(sw.interfaces).filter(
            (i) => /^Vlan/.test(i.name) && i.ip !== null,
          );
          return card(
            `${sw.id}`,
            h(
              "div",
              { class: "stack" },
              table(
                [
                  { label: "VLAN", render: (r) => h("b", null, r.id) },
                  {
                    label: "Name",
                    render: (r) => r.name || h("span", { class: "muted" }, "not named"),
                  },
                  {
                    label: "Access ports",
                    render: (r) =>
                      (access.get(r.id) || []).map((p) => shortIf(p.name)).join(", ") ||
                      h("span", { class: "muted" }, "none"),
                  },
                  {
                    label: "Carried on trunks",
                    render: (r) =>
                      trunks
                        .filter((p) => !p.trunkAllowed || p.trunkAllowed.includes(r.id))
                        .map((p) => shortIf(p.name))
                        .join(", ") || h("span", { class: "muted" }, "none"),
                  },
                  {
                    label: "Gateway (SVI)",
                    render: (r) => {
                      const s = svis.find((i) => i.name === `Vlan${r.id}`);
                      return s ? h("code", null, cidr(s.ip, s.len)) : "";
                    },
                  },
                ],
                ids.map((id) => ({ id, name: names.find((n) => n.id === id)?.name })),
                { dense: true },
              ),
              trunks.length
                ? kv(
                    trunks.map((p) => [
                      `Trunk ${shortIf(p.name)}`,
                      `native VLAN ${p.nativeVlan}, allows ${p.trunkAllowed ? p.trunkAllowed.join(", ") || "nothing" : "all VLANs"}`,
                    ]),
                  )
                : null,
            ),
          );
        }),
      ),
    );
  }

  // ---------------------------------------------------------------- as-built document
  async function asbuilt() {
    mount(body, h("p", { class: "muted" }, "Generating the document…"));
    try {
      const res = await api(`/projects/${ctx.projectId()}/export/documentation`, { raw: true });
      const text = await res.text();
      mount(
        body,
        h(
          "div",
          { class: "stack" },
          callout(
            "",
            "Generated by the lab service from the live network: every address, cable, VLAN and routing protocol in this project.",
          ),
          renderMarkdown(text),
        ),
      );
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  ctx.on((type) => {
    if (type === "project" && section !== "asbuilt") draw();
  });
  draw();
  return { node: root, onShow: draw };
}
