// Device tables dock: what a device has learned (routes, ARP, MAC, STP, OSPF, NAT, DHCP, counters) and the network-wide control plane.
import {
  h,
  get,
  mount,
  field,
  badge,
  callout,
  table,
  fmt,
  segmented,
  kv,
  describeError,
  barList,
  empty,
} from "./kit.js";
import { ntoa, shortIf, isHost, isSwitch, KIND_LABEL } from "./netutil.js";

const KINDS = [
  ["routes", "Routes"],
  ["arp", "ARP"],
  ["mac", "MAC table"],
  ["stp", "Spanning tree"],
  ["ospf", "OSPF"],
  ["nat", "NAT"],
  ["dhcp", "DHCP"],
  ["acls", "Access lists"],
  ["sessions", "Sessions"],
  ["counters", "Counters"],
  ["control", "Whole network"],
];

const problemText = (p) => (typeof p === "string" ? p : p?.message || p?.text || JSON.stringify(p));

export function tablesPanel(ctx) {
  const root = h("div", { class: "stack" });
  const toolbar = h("div", { class: "row wrap", style: { alignItems: "end" } });
  const body = h("div");
  root.append(toolbar, body);
  let kind = "routes";
  let device = null;
  let ticket = 0;

  const devices = () => Object.values(ctx.topology().devices);
  const defaultDevice = () =>
    ctx.selection()?.type === "device"
      ? ctx.selection().id
      : devices().find((d) => !isHost(d))?.id || devices()[0]?.id;

  function drawToolbar() {
    if (!device || !ctx.topology().devices[device]) device = defaultDevice();
    const sel = field("Device", {
      type: "select",
      value: device,
      options: devices().map((d) => [d.id, `${d.id} (${KIND_LABEL[d.kind]})`]),
    });
    sel.input.addEventListener("change", () => {
      device = sel.get();
      load();
    });
    mount(
      toolbar,
      kind === "control" ? null : h("div", { style: { minWidth: "200px" } }, sel.node),
      segmented(KINDS, kind, (k) => {
        kind = k;
        drawToolbar();
        load();
      }),
      h("button", { class: "btn sm", type: "button", onclick: () => load() }, "Refresh"),
    );
  }

  async function load() {
    const mine = ++ticket;
    mount(body, h("p", { class: "muted" }, "Reading from the simulator…"));
    try {
      const node = kind === "control" ? await controlPlane() : await deviceTable();
      if (mine === ticket) mount(body, node);
    } catch (e) {
      if (mine === ticket)
        mount(
          body,
          e.status === 404 || e.status === 400
            ? callout("warn", `${device} has no ${kind} table: ${describeError(e)}`)
            : callout("bad", describeError(e)),
        );
    }
  }

  // ---------------------------------------------------------------- per-device tables
  async function deviceTable() {
    const d = ctx.topology().devices[device];
    const data = await get(
      `/projects/${ctx.projectId()}/devices/${encodeURIComponent(device)}/tables/${kind}`,
    );
    switch (kind) {
      case "routes":
        return routesView(data.routes, d);
      case "arp":
        return arpView(data.arp);
      case "mac":
        return macView(data.mac, d);
      case "stp":
        return stpView(data.stp);
      case "ospf":
        return ospfView(data);
      case "nat":
        return natView(data.translations);
      case "dhcp":
        return dhcpView(data);
      case "counters":
        return countersView(data.counters);
      case "acls":
        return aclView(data);
      case "sessions":
        return sessionsView(data.sessions);
      case "rip":
        return h("pre", { class: "mono" }, JSON.stringify(data, null, 2));
      default:
        return h("p", null, "Unknown table");
    }
  }

  const codeBadge = (c) =>
    badge(c, { C: "up", L: "info", S: "warn", O: "info", R: "info" }[c] || "");

  function routesView(routes, d) {
    if (!routes.length)
      return empty(
        "No routes",
        isHost(d)
          ? "Hosts use their default gateway; set one in the inspector."
          : "No interface is up with an address and nothing was learned. Check interface status and routing protocols.",
      );
    const codes = {
      C: "connected",
      L: "local",
      S: "static",
      O: "OSPF",
      R: "RIP",
      "S*": "default (static)",
      "O IA": "OSPF inter-area",
      "O E2": "OSPF external",
    };
    const used = [...new Set(routes.map((r) => r.code))];
    return h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "row wrap small muted" },
        used.map((c) => h("span", null, codeBadge(c), ` ${codes[c] || c}`)),
      ),
      table(
        [
          { label: "Code", render: (r) => codeBadge(r.code) },
          { label: "Prefix", render: (r) => h("code", null, r.prefix), key: "prefix" },
          {
            label: "AD / metric",
            render: (r) => `${r.ad} / ${r.metric}`,
            sort: (r) => r.ad * 100000 + r.metric,
          },
          {
            label: "Via",
            sortable: false,
            render: (r) =>
              h(
                "div",
                null,
                r.nextHops.map((n) =>
                  h(
                    "div",
                    { class: "mono" },
                    n.ip
                      ? `${n.ip} out ${shortIf(n.interface)}`
                      : `directly connected, ${shortIf(n.interface)}`,
                  ),
                ),
              ),
          },
          { label: "Area", render: (r) => r.area ?? "" },
        ],
        routes,
        { dense: true },
      ),
    );
  }

  const arpView = (rows) =>
    rows.length
      ? table(
          [
            { label: "IP address", key: "ip", render: (r) => h("code", null, r.ip) },
            { label: "MAC address", render: (r) => h("code", null, r.mac), key: "mac" },
            { label: "Interface", render: (r) => shortIf(r.interface), key: "interface" },
            { label: "Age", render: (r) => `${r.ageSec} s`, key: "ageSec" },
          ],
          rows,
          { dense: true },
        )
      : empty(
          "ARP cache is empty",
          "Entries appear after the device sends traffic to a neighbour on a connected network.",
        );

  function macView(rows, d) {
    if (!isSwitch(d) && !rows.length)
      return empty("Not a switch", "MAC address tables belong to switches.");
    if (!rows.length)
      return empty(
        "MAC table is empty",
        "Switches learn source addresses as frames arrive. Send traffic through this switch first.",
      );
    return table(
      [
        { label: "VLAN", key: "vlan" },
        { label: "MAC address", render: (r) => h("code", null, r.mac), key: "mac" },
        { label: "Port", render: (r) => shortIf(r.port), key: "port" },
        {
          label: "Type",
          render: (r) => badge(r.type, r.type === "static" ? "info" : ""),
          key: "type",
        },
        {
          label: "Age",
          render: (r) => (r.ageSec === null || r.ageSec === undefined ? "" : `${r.ageSec} s`),
          key: "ageSec",
        },
      ],
      rows,
      { dense: true },
    );
  }

  function stpView(stp) {
    const vlans = Object.keys(stp);
    if (!vlans.length)
      return empty(
        "Spanning tree has nothing to report",
        "This device is not running spanning tree.",
      );
    return h(
      "div",
      { class: "stack" },
      vlans.map((v) => {
        const s = stp[v];
        return h(
          "section",
          { class: "card" },
          h(
            "div",
            { class: "card-h" },
            h("h3", null, `VLAN ${v}`),
            s.isRoot
              ? badge("this switch is the root", "up")
              : badge(`root port ${shortIf(s.rootPort || "")}, cost ${s.rootPathCost}`, "info"),
            s.stp ? null : badge("spanning tree off", "warn"),
          ),
          h(
            "div",
            { class: "card-b" },
            h("p", { class: "small muted" }, `Bridge ID ${s.bridgeId}`),
            table(
              [
                { label: "Port", render: (p) => shortIf(p.ifc) },
                {
                  label: "Role",
                  render: (p) =>
                    badge(
                      p.role,
                      p.role === "root" ? "info" : p.role === "designated" ? "up" : "warn",
                    ),
                },
                {
                  label: "State",
                  render: (p) =>
                    badge(
                      p.state,
                      p.state === "forwarding"
                        ? "up"
                        : p.state === "blocking" || p.state === "discarding"
                          ? "down"
                          : "warn",
                    ),
                },
                { label: "Cost", key: "cost" },
                { label: "PortFast", render: (p) => (p.portfast ? "yes" : "") },
              ],
              s.ports,
              { dense: true },
            ),
          ),
        );
      }),
    );
  }

  function ospfView(o) {
    if (!o.routerId)
      return empty(
        "OSPF is not running on this device",
        'Add a "router ospf" process and a network statement that matches an interface.',
      );
    return h(
      "div",
      { class: "stack" },
      kv([
        ["Router ID", o.routerId],
        ["Neighbours", o.neighbors.length],
        ["Areas", o.spf ? Object.keys(o.spf.areas).join(", ") : ""],
      ]),
      o.problems.length
        ? callout(
            "warn",
            h("b", null, "Problems found"),
            h(
              "ul",
              { style: { margin: "6px 0 0", paddingLeft: "18px" } },
              o.problems.map((p) => h("li", null, problemText(p))),
            ),
          )
        : null,
      o.neighbors.length
        ? table(
            [
              { label: "Neighbour", render: (n) => `${n.neighborDevice || n.neighborId}` },
              { label: "Router ID", key: "neighborId" },
              {
                label: "State",
                render: (n) =>
                  badge(
                    n.state,
                    n.state.startsWith("FULL")
                      ? "up"
                      : n.state.startsWith("2WAY")
                        ? "warn"
                        : "down",
                  ),
              },
              { label: "Address", render: (n) => ntoa(n.address) },
              { label: "Interface", render: (n) => shortIf(n.ifc) },
              { label: "Area", key: "area" },
              { label: "Priority", key: "priority" },
            ],
            o.neighbors,
            { dense: true },
          )
        : callout(
            "warn",
            "No neighbours. Hello and dead timers, area numbers, subnet masks and network types must match on both ends.",
          ),
      o.spf
        ? h(
            "div",
            null,
            h("h4", null, "Shortest path costs from this router"),
            ...Object.entries(o.spf.areas).map(([area, a]) =>
              h(
                "div",
                null,
                h(
                  "div",
                  { class: "small muted" },
                  `Area ${area}, ${a.reachableRouters} routers reachable`,
                ),
                barList(
                  Object.entries(a.costs).map(([r, c]) => ({ label: r, value: c })),
                  { max: Math.max(1, ...Object.values(a.costs)) },
                ),
              ),
            ),
          )
        : null,
    );
  }

  const natView = (rows) =>
    rows.length
      ? table(
          Object.keys(rows[0]).map((k) => ({ label: k, render: (r) => String(r[k]) })),
          rows,
          { dense: true },
        )
      : empty(
          "No active translations",
          "Translations appear when inside hosts send traffic through a NAT overload or static rule.",
        );

  function dhcpView(d) {
    return h(
      "div",
      { class: "stack" },
      h("h4", null, "Pools"),
      d.pools.length
        ? table(
            Object.keys(d.pools[0]).map((k) => ({ label: k, render: (r) => fmtCell(k, r[k]) })),
            d.pools,
            { dense: true },
          )
        : h("p", { class: "muted" }, "No DHCP pools are configured on this device."),
      h("h4", null, "Leases handed out"),
      d.bindings.length
        ? table(
            Object.keys(d.bindings[0]).map((k) => ({ label: k, render: (r) => fmtCell(k, r[k]) })),
            d.bindings,
            { dense: true },
          )
        : h("p", { class: "muted" }, "No leases yet."),
    );
  }

  const fmtCell = (k, v) =>
    typeof v === "number" && v > 65535 && /ip|addr|router|gateway|network|server/i.test(k)
      ? ntoa(v)
      : Array.isArray(v)
        ? v.join(", ")
        : v === null || v === undefined
          ? ""
          : typeof v === "object"
            ? JSON.stringify(v)
            : String(v);

  function aclView(data) {
    if (!data.acls.length)
      return empty(
        "No access lists on this device",
        'Create one in the terminal with "ip access-list extended NAME".',
      );
    return h(
      "div",
      { class: "stack" },
      data.acls.map((a) =>
        h(
          "section",
          { class: "card" },
          h("div", { class: "card-h" }, h("h3", null, a.name), badge(a.type)),
          h(
            "div",
            { class: "card-b stack" },
            table(
              [
                { label: "#", render: (r) => r.i + 1 },
                { label: "Rule", render: (r) => h("code", null, r.text) },
                { label: "Hits", render: (r) => fmt.num(r.hits) },
              ],
              a.rules.map((r, i) => ({ ...r, i })),
              { dense: true },
            ),
            data.analysis?.[a.name]?.findings?.length
              ? callout(
                  "warn",
                  h("b", null, "Rule analysis"),
                  h(
                    "ul",
                    { style: { margin: "6px 0 0", paddingLeft: "18px" } },
                    data.analysis[a.name].findings.map((f) =>
                      h("li", null, `${f.type}: ${f.effect || f.rule}`),
                    ),
                  ),
                )
              : null,
          ),
        ),
      ),
    );
  }

  const sessionsView = (rows) =>
    rows.length
      ? table(
          [
            { label: "Protocol", key: "proto" },
            { label: "Source", render: (s) => `${s.src}${s.sport ? `:${s.sport}` : ""}` },
            { label: "Destination", render: (s) => `${s.dst}${s.dport ? `:${s.dport}` : ""}` },
            { label: "Idle", render: (s) => `${s.idleSec} s` },
          ],
          rows,
          { dense: true },
        )
      : empty(
          "No tracked sessions",
          "Stateful firewall sessions appear when permitted traffic crosses this device.",
        );

  function countersView(c) {
    const rows = Object.entries(c).map(([name, v]) => ({ name, ...v }));
    if (!rows.length)
      return empty("No counters yet", "Counters start counting when frames cross an interface.");
    return table(
      [
        { label: "Interface", render: (r) => shortIf(r.name), key: "name" },
        { label: "Frames in", render: (r) => fmt.num(r.rxPackets), key: "rxPackets" },
        { label: "Frames out", render: (r) => fmt.num(r.txPackets), key: "txPackets" },
        { label: "Bytes in", render: (r) => fmt.bytes(r.rxBytes), key: "rxBytes" },
        { label: "Bytes out", render: (r) => fmt.bytes(r.txBytes), key: "txBytes" },
        { label: "Broadcasts", render: (r) => fmt.num(r.broadcasts), key: "broadcasts" },
        {
          label: "Drops",
          render: (r) => (r.drops ? h("span", { class: "bad" }, fmt.num(r.drops)) : "0"),
          key: "drops",
        },
        {
          label: "Errors",
          render: (r) => (r.errors ? h("span", { class: "bad" }, fmt.num(r.errors)) : "0"),
          key: "errors",
        },
      ],
      rows,
      { dense: true },
    );
  }

  // ---------------------------------------------------------------- network-wide control plane
  async function controlPlane() {
    const c = await get(`/projects/${ctx.projectId()}/control`);
    const routers = Object.entries(c.routers).filter(([, r]) => r.length);
    const out = h("div", { class: "stack" });
    if (c.diagnostics?.length)
      out.append(
        callout(
          "warn",
          h("b", null, "Diagnostics"),
          h(
            "ul",
            { style: { margin: "6px 0 0", paddingLeft: "18px" } },
            c.diagnostics.map((x) => h("li", null, problemText(x))),
          ),
        ),
      );
    out.append(
      h(
        "section",
        { class: "card" },
        h(
          "div",
          { class: "card-h" },
          h("h3", null, "Routing tables"),
          badge(`${routers.length} routing devices`),
        ),
        h(
          "div",
          { class: "card-b stack" },
          routers.length
            ? routers.map(([name, rs]) =>
                h(
                  "details",
                  { open: routers.length <= 3 },
                  h(
                    "summary",
                    null,
                    h("b", null, name),
                    h("span", { class: "muted small" }, `  ${rs.length} routes`),
                  ),
                  table(
                    [
                      { label: "Code", render: (r) => codeBadge(r.code) },
                      { label: "Prefix", render: (r) => h("code", null, r.prefix) },
                      { label: "AD / metric", render: (r) => `${r.ad} / ${r.metric}` },
                      {
                        label: "Via",
                        render: (r) =>
                          r.nextHops
                            .map((n) =>
                              n.ip ? `${n.ip} (${shortIf(n.interface)})` : shortIf(n.interface),
                            )
                            .join(", "),
                      },
                    ],
                    rs,
                    { dense: true },
                  ),
                ),
              )
            : h("p", { class: "muted" }, "No device has any routes."),
        ),
      ),
    );
    const nbrs = Object.entries(c.ospf?.neighbors || {});
    if (nbrs.length) {
      out.append(
        h(
          "section",
          { class: "card" },
          h(
            "div",
            { class: "card-h" },
            h("h3", null, "OSPF"),
            c.ospf.problems.length
              ? badge(`${c.ospf.problems.length} problems`, "down")
              : badge("no problems found", "up"),
          ),
          h(
            "div",
            { class: "card-b stack" },
            c.ospf.problems.length
              ? callout(
                  "warn",
                  h(
                    "ul",
                    { style: { margin: 0, paddingLeft: "18px" } },
                    c.ospf.problems.map((p) => h("li", null, problemText(p))),
                  ),
                )
              : null,
            h("h4", null, "Segments"),
            table(
              [
                { label: "Area", key: "area" },
                { label: "Prefix", render: (s) => h("code", null, s.prefix) },
                { label: "Type", key: "networkType" },
                { label: "Members", render: (s) => s.members.join(", ") },
                { label: "DR", key: "dr" },
                { label: "BDR", key: "bdr" },
              ],
              c.ospf.segments,
              { dense: true },
            ),
            h("h4", null, "Adjacencies"),
            table(
              [
                { label: "Router", key: "r" },
                { label: "Neighbour", key: "n" },
                {
                  label: "State",
                  render: (x) => badge(x.state, x.state.startsWith("FULL") ? "up" : "warn"),
                },
                { label: "Interface", render: (x) => shortIf(x.ifc) },
                { label: "Area", key: "area" },
              ],
              nbrs.flatMap(([r, list]) =>
                list.map((n) => ({
                  r,
                  n: n.neighborDevice || n.neighborId,
                  state: n.state,
                  ifc: n.ifc,
                  area: n.area,
                })),
              ),
              { dense: true },
            ),
            h("h4", null, "Link-state database"),
            ...Object.entries(c.ospf.lsdb).map(([area, l]) =>
              h(
                "div",
                { class: "small" },
                h("b", null, `Area ${area}: `),
                `${l.routers.length} routers, ${l.transitNetworks.length} transit networks, ${l.stubNetworks.length} stub networks`,
              ),
            ),
          ),
        ),
      );
    }
    out.append(
      h(
        "section",
        { class: "card" },
        h(
          "div",
          { class: "card-h" },
          h("h3", null, "RIP"),
          c.rip.converged ? badge("converged", "up") : badge("not converged", "warn"),
        ),
        h(
          "div",
          { class: "card-b" },
          Object.keys(c.rip.neighbors || {}).length
            ? h("pre", { class: "mono" }, JSON.stringify(c.rip.neighbors, null, 2))
            : h("p", { class: "muted" }, `No RIP neighbours. ${c.rip.rounds} update rounds ran.`),
        ),
      ),
    );
    return out;
  }

  ctx.on((type) => {
    if (
      type === "selection" &&
      kind !== "control" &&
      ctx.selection()?.type === "device" &&
      ctx.selection().id !== device
    ) {
      device = ctx.selection().id;
      drawToolbar();
      load();
    }
  });
  ctx.on((type) => {
    if (type === "project") load();
  });
  drawToolbar();
  load();
  return {
    node: root,
    onShow: () => {
      drawToolbar();
      load();
    },
  };
}
