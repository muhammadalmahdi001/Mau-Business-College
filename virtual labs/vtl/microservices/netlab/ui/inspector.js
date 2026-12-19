// Right-hand inspector: whatever is selected on the canvas, with the controls to change it.
import {
  h,
  get,
  put,
  patch,
  del,
  mount,
  toast,
  badge,
  callout,
  field,
  dialog,
  confirmDialog,
  promptDialog,
  attempt,
  table,
  kv,
  fmt,
  copyText,
} from "./kit.js";
import {
  ntoa,
  aton,
  cidr,
  shortIf,
  KIND_LABEL,
  isHost,
  isSwitch,
  isRouting,
  peerOf,
  linksOf,
  physicalInterfaces,
} from "./netutil.js";

export function inspectorPanel(ctx) {
  const node = h("div");
  let token = 0;

  function update() {
    const sel = ctx.selection();
    const t = ctx.topology();
    if (!sel) {
      mount(node, overview(t));
      return;
    }
    if (sel.type === "link") {
      const link = t.links.find((l) => l.id === sel.id);
      mount(node, link ? linkView(link) : overview(t));
      return;
    }
    const dev = t.devices[sel.id];
    if (!dev) {
      mount(node, overview(t));
      return;
    }
    const mine = ++token;
    mount(node, deviceShell(dev, null));
    get(`/projects/${ctx.projectId()}/devices/${encodeURIComponent(dev.id)}`)
      .then((view) => {
        if (mine === token && ctx.selection()?.id === dev.id) mount(node, deviceShell(dev, view));
      })
      .catch((e) => {
        if (mine === token) mount(node, deviceShell(dev, null, e.message));
      });
  }

  // ---------------------------------------------------------------- nothing selected
  function overview(t) {
    const devs = Object.values(t.devices);
    const kinds = {};
    for (const d of devs) kinds[d.kind] = (kinds[d.kind] || 0) + 1;
    return h(
      "div",
      null,
      h(
        "div",
        { class: "sec" },
        h("h3", null, "Network"),
        h(
          "p",
          { class: "muted small" },
          "Click a device or a cable to see and change it. Double-click a device to open its terminal. Hold Alt while dragging to skip grid snapping.",
        ),
        h(
          "div",
          { class: "row wrap" },
          Object.entries(kinds).map(([k, n]) =>
            badge(`${n} ${KIND_LABEL[k] || k}${n === 1 ? "" : "s"}`),
          ),
        ),
      ),
      h(
        "div",
        { class: "sec" },
        h("h3", null, "Devices"),
        devs.length
          ? table(
              [
                {
                  label: "Name",
                  render: (d) =>
                    h(
                      "a",
                      {
                        href: "#",
                        onclick: (e) => {
                          e.preventDefault();
                          ctx.select({ type: "device", id: d.id });
                        },
                      },
                      d.id,
                    ),
                },
                { label: "Type", render: (d) => KIND_LABEL[d.kind] || d.kind },
                { label: "Cables", render: (d) => linksOf(t, d.id).length },
              ],
              devs,
              { dense: true },
            )
          : h(
              "p",
              { class: "muted" },
              "The canvas is empty. Choose a device from the toolbar and click on the canvas to place it.",
            ),
      ),
      h(
        "div",
        { class: "sec" },
        h("h3", null, "Cables"),
        t.links.length
          ? table(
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
                },
                { label: "Between", render: (l) => `${l.a.dev} – ${l.b.dev}` },
                {
                  label: "State",
                  render: (l) => badge(l.up ? "up" : "down", l.up ? "up" : "down"),
                },
              ],
              t.links,
              { dense: true },
            )
          : h("p", { class: "muted" }, "No cables yet. Use Cable in the toolbar."),
      ),
    );
  }

  // ---------------------------------------------------------------- link
  function linkView(link) {
    const t = ctx.topology();
    const up = field("Cable is connected", { type: "checkbox", value: link.up });
    const bw = field("Bandwidth (Mbps)", { type: "number", value: link.bandwidthMbps, min: 1 });
    const delay = field("Delay (ms)", { type: "number", value: link.delayMs, min: 0, step: 0.1 });
    const loss = field("Packet loss (%)", {
      type: "number",
      value: link.lossPct,
      min: 0,
      max: 100,
      step: 0.1,
    });
    const end = (e) =>
      h(
        "div",
        null,
        h(
          "a",
          {
            href: "#",
            onclick: (ev) => {
              ev.preventDefault();
              ctx.select({ type: "device", id: e.dev });
            },
          },
          h("b", null, e.dev),
        ),
        h("span", { class: "mono muted" }, `  ${e.ifc}`),
      );
    const a = t.devices[link.a.dev]?.interfaces[link.a.ifc];
    const b = t.devices[link.b.dev]?.interfaces[link.b.ifc];
    const warnings = [];
    if (a && b && a.speedMbps !== b.speedMbps)
      warnings.push(
        `Port speeds differ: ${link.a.dev} runs ${a.speedMbps} Mb/s, ${link.b.dev} runs ${b.speedMbps} Mb/s.`,
      );
    if (a?.shutdown)
      warnings.push(`${link.a.dev} ${shortIf(link.a.ifc)} is administratively shut down.`);
    if (b?.shutdown)
      warnings.push(`${link.b.dev} ${shortIf(link.b.ifc)} is administratively shut down.`);
    return h(
      "div",
      null,
      h(
        "div",
        { class: "sec" },
        h("h3", null, `Cable ${link.id}`, badge(link.up ? "up" : "down", link.up ? "up" : "down")),
        end(link.a),
        end(link.b),
        warnings.map((w) =>
          h("div", { class: "callout warn small", style: { marginTop: "8px" } }, w),
        ),
      ),
      h(
        "div",
        { class: "sec" },
        h("h3", null, "Cable properties"),
        h(
          "div",
          { class: "form-stack" },
          up.node,
          h("div", { class: "form-grid" }, bw.node, delay.node, loss.node),
          h(
            "div",
            { class: "btn-row" },
            h(
              "button",
              {
                class: "btn primary sm",
                type: "button",
                onclick: async () => {
                  const res = await attempt(
                    () =>
                      patch(`/projects/${ctx.projectId()}/links/${encodeURIComponent(link.id)}`, {
                        up: up.get(),
                        bandwidthMbps: bw.get(),
                        delayMs: delay.get(),
                        lossPct: loss.get(),
                      }),
                    { ok: "Cable updated" },
                  );
                  if (res) ctx.refresh({ quiet: true });
                },
              },
              "Apply",
            ),
            h(
              "button",
              {
                class: "btn sm",
                type: "button",
                onclick: async () => {
                  const res = await attempt(
                    () =>
                      patch(`/projects/${ctx.projectId()}/links/${encodeURIComponent(link.id)}`, {
                        up: !link.up,
                      }),
                    { ok: link.up ? "Cable pulled" : "Cable reconnected" },
                  );
                  if (res) ctx.refresh({ quiet: true });
                },
              },
              link.up ? "Pull the cable" : "Reconnect",
            ),
          ),
        ),
      ),
      h(
        "div",
        { class: "sec" },
        h("h3", null, "What if this cable fails?"),
        h(
          "p",
          { class: "muted small" },
          "Runs a failure analysis on a copy of the network. Your project is not changed.",
        ),
        h(
          "button",
          {
            class: "btn sm",
            type: "button",
            onclick: async () => {
              const m = await import("./analysis.js");
              m.showFailureImpact(ctx, { link: link.id });
            },
          },
          "Show failure impact",
        ),
      ),
      h(
        "div",
        { class: "sec" },
        h(
          "button",
          {
            class: "btn danger sm",
            type: "button",
            onclick: async () => {
              if (
                !(await confirmDialog(
                  "Remove cable",
                  `Disconnect ${link.a.dev} ${shortIf(link.a.ifc)} from ${link.b.dev} ${shortIf(link.b.ifc)}?`,
                  { confirmLabel: "Remove cable", danger: true },
                ))
              )
                return;
              if (
                (await attempt(
                  () => del(`/projects/${ctx.projectId()}/links/${encodeURIComponent(link.id)}`),
                  { ok: "Cable removed" },
                )) !== undefined
              ) {
                ctx.select(null);
                ctx.refresh({ quiet: true });
              }
            },
          },
          "Remove cable",
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- device
  function deviceShell(dev, view, errorText) {
    const t = ctx.topology();
    const box = h("div");
    box.append(
      h(
        "div",
        { class: "sec" },
        h("h3", null, dev.id, badge(KIND_LABEL[dev.kind] || dev.kind)),
        h(
          "div",
          { class: "muted small" },
          dev.hostname !== dev.id ? `Hostname ${dev.hostname}` : " ",
        ),
        h(
          "div",
          { class: "btn-row", style: { marginTop: "8px" } },
          !isHost(dev) || true
            ? h(
                "button",
                {
                  class: "btn primary sm",
                  type: "button",
                  onclick: () => ctx.openTerminal(dev.id),
                },
                isHost(dev) ? "Open shell" : "Open CLI",
              )
            : null,
          h(
            "button",
            { class: "btn sm", type: "button", onclick: () => ctx.openTab("traffic") },
            "Send traffic",
          ),
          h(
            "button",
            { class: "btn sm", type: "button", onclick: () => ctx.openTab("tables") },
            "Tables",
          ),
          h(
            "button",
            { class: "btn sm", type: "button", onclick: () => renameDevice(dev) },
            "Rename",
          ),
          h(
            "button",
            { class: "btn sm danger", type: "button", onclick: () => removeDevice(dev) },
            "Delete",
          ),
        ),
      ),
    );
    if (errorText)
      box.append(
        h("div", { class: "sec" }, callout("bad", `Could not read this device: ${errorText}`)),
      );
    if (!view) {
      if (!errorText) box.append(h("div", { class: "sec muted" }, "Loading device…"));
      box.append(interfaceSection(dev, null, t));
      return box;
    }
    if (isHost(dev)) box.append(hostSection(dev, view));
    box.append(interfaceSection(dev, view, t));
    box.append(summarySection(dev, view));
    return box;
  }

  async function renameDevice(dev) {
    const name = await promptDialog("Rename device", {
      label: "New name (letters, digits and dashes)",
      value: dev.id,
    });
    if (!name || name === dev.id) return;
    const res = await attempt(
      () =>
        patch(`/projects/${ctx.projectId()}/devices/${encodeURIComponent(dev.id)}`, {
          name: name.trim(),
        }),
      { ok: "Renamed" },
    );
    if (res) {
      await ctx.refresh({ quiet: true });
      ctx.select({ type: "device", id: name.trim() });
    }
  }

  async function removeDevice(dev) {
    const n = linksOf(ctx.topology(), dev.id).length;
    if (
      !(await confirmDialog(
        "Delete device",
        `Delete ${dev.id}${n ? ` and its ${n} cable${n === 1 ? "" : "s"}` : ""}? Its configuration is lost.`,
        { confirmLabel: "Delete device", danger: true },
      ))
    )
      return;
    if (
      (await attempt(
        () => del(`/projects/${ctx.projectId()}/devices/${encodeURIComponent(dev.id)}`),
        { ok: `${dev.id} deleted` },
      )) !== undefined
    ) {
      ctx.select(null);
      ctx.refresh({ quiet: true });
    }
  }

  // ---------------------------------------------------------------- host addressing
  function hostSection(dev, view) {
    const nic = view.interfaces.Ethernet0;
    const ip = field("IP address", {
      value: nic?.ip === null || nic?.ip === undefined ? "" : ntoa(nic.ip),
      placeholder: view.host.dhcpClient ? "from DHCP" : "192.168.1.10",
    });
    const len = field("Prefix length", { type: "number", value: nic?.len ?? 24, min: 1, max: 32 });
    const gw = field("Default gateway", {
      value: view.host.gateway === null ? "" : ntoa(view.host.gateway),
      placeholder: "192.168.1.1",
    });
    const dns = field("DNS servers", {
      value: (view.host.dns || []).map(ntoa).join(", "),
      placeholder: "8.8.8.8, 1.1.1.1",
      hint: "Up to four, separated by commas",
    });
    const down = field("Network card disabled", { type: "checkbox", value: nic?.shutdown });
    const note = view.host.dhcpClient
      ? callout(
          "",
          "This host gets its address by DHCP. Setting a static address here turns DHCP off for it.",
        )
      : null;
    return h(
      "div",
      { class: "sec" },
      h("h3", null, "Addressing"),
      note,
      h(
        "div",
        { class: "form-stack", style: { marginTop: note ? "8px" : 0 } },
        h("div", { class: "form-grid two" }, ip.node, len.node),
        gw.node,
        dns.node,
        down.node,
        h(
          "div",
          { class: "btn-row" },
          h(
            "button",
            {
              class: "btn primary sm",
              type: "button",
              onclick: async () => {
                const body = {};
                const ipText = ip.get().trim();
                if (ipText) {
                  if (aton(ipText) === null) {
                    toast("That is not a valid IPv4 address.", "err");
                    return;
                  }
                  body.ip = ipText;
                  body.len = len.get() ?? 24;
                } else if (nic?.ip !== null && !view.host.dhcpClient) body.ip = null;
                const gwText = gw.get().trim();
                if (gwText) {
                  if (aton(gwText) === null) {
                    toast("The gateway is not a valid IPv4 address.", "err");
                    return;
                  }
                  body.gateway = gwText;
                } else body.gateway = null;
                const dnsList = dns
                  .get()
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean);
                if (dnsList.some((d) => aton(d) === null)) {
                  toast("One of the DNS servers is not a valid IPv4 address.", "err");
                  return;
                }
                body.dns = dnsList;
                body.shutdown = down.get();
                if (
                  await attempt(
                    () =>
                      put(
                        `/projects/${ctx.projectId()}/devices/${encodeURIComponent(dev.id)}/host`,
                        body,
                      ),
                    { ok: "Host settings saved" },
                  )
                ) {
                  await ctx.refresh({ quiet: true });
                }
              },
            },
            "Save addressing",
          ),
        ),
      ),
      servicesBlock(dev, view),
    );
  }

  function servicesBlock(dev, view) {
    const services = view.services || [];
    const wrap = h(
      "div",
      { style: { marginTop: "14px" } },
      h("h4", null, "Services listening on this host"),
    );
    const save = async (list) => {
      if (
        await attempt(
          () =>
            put(`/projects/${ctx.projectId()}/devices/${encodeURIComponent(dev.id)}/host`, {
              services: list,
            }),
          { ok: "Services saved" },
        )
      )
        update();
    };
    wrap.append(
      services.length
        ? table(
            [
              { label: "Service", render: (s) => s.name },
              { label: "Port", render: (s) => `${s.proto}/${s.port}` },
              {
                label: "On",
                render: (s) =>
                  h("input", {
                    type: "checkbox",
                    checked: s.enabled !== false,
                    onchange: (e) =>
                      save(
                        services.map((x) => (x === s ? { ...x, enabled: e.target.checked } : x)),
                      ),
                  }),
              },
              {
                label: "",
                render: (s) =>
                  h(
                    "button",
                    {
                      class: "btn ghost sm",
                      type: "button",
                      onclick: () => save(services.filter((x) => x !== s)),
                    },
                    "Remove",
                  ),
              },
            ],
            services,
            { dense: true },
          )
        : h(
            "p",
            { class: "muted small" },
            "Nothing is listening. A TCP connection to this host will be refused.",
          ),
    );
    const name = field("Name", { placeholder: "http" });
    const port = field("Port", { type: "number", min: 1, max: 65535, placeholder: "80" });
    const proto = field("Protocol", { type: "select", options: ["tcp", "udp"] });
    wrap.append(
      h(
        "div",
        { class: "form-grid", style: { marginTop: "8px", alignItems: "end" } },
        name.node,
        port.node,
        proto.node,
        h(
          "button",
          {
            class: "btn sm",
            type: "button",
            onclick: () => {
              const p = port.get();
              if (!p) {
                toast("Enter a port number.", "err");
                return;
              }
              save([
                ...services,
                { proto: proto.get(), port: p, name: name.get() || String(p), enabled: true },
              ]);
            },
          },
          "Add service",
        ),
      ),
    );
    return wrap;
  }

  // ---------------------------------------------------------------- interfaces
  function interfaceSection(dev, view, t) {
    const status = view?.status || {};
    const ifaces = physicalInterfaces(dev);
    const extra = Object.values(dev.interfaces).filter(
      (i) =>
        !ifaces.includes(i) &&
        (i.ip !== null || /^(Vlan|Loopback)/.test(i.name) || i.name.includes(".")),
    );
    const rows = [...ifaces, ...extra];
    return h(
      "div",
      { class: "sec" },
      h("h3", null, "Interfaces"),
      table(
        [
          {
            label: "Port",
            render: (i) => h("span", { class: "mono", title: i.name }, shortIf(i.name)),
          },
          { label: "Address / mode", render: (i) => ifaceDescription(dev, i) },
          { label: "Status", render: (i) => statusBadge(status[i.name], i) },
          {
            label: "Far end",
            render: (i) => {
              const p = peerOf(t, dev.id, i.name);
              return p
                ? h("span", { class: "mono" }, `${p.far.dev} ${shortIf(p.far.ifc)}`)
                : h("span", { class: "muted" }, "free");
            },
          },
          {
            label: "",
            render: (i) =>
              h(
                "button",
                { class: "btn ghost sm", type: "button", onclick: () => editInterface(dev, i) },
                "Edit",
              ),
          },
        ],
        rows,
        { dense: true },
      ),
    );
  }

  function ifaceDescription(dev, i) {
    if (isSwitch(dev) && i.mode !== "routed" && !/^Vlan|^Loopback/.test(i.name)) {
      if (i.mode === "trunk")
        return h(
          "span",
          { class: "small" },
          `trunk, native ${i.nativeVlan}`,
          i.trunkAllowed ? `, allows ${i.trunkAllowed.join(",") || "none"}` : ", allows all",
        );
      return h("span", { class: "small" }, `access VLAN ${i.accessVlan}`);
    }
    return i.ip !== null
      ? h("span", { class: "mono" }, cidr(i.ip, i.len))
      : h("span", { class: "muted" }, "no address");
  }

  function statusBadge(s, i) {
    if (!s) return badge(i.shutdown ? "shut" : "…", i.shutdown ? "warn" : "");
    if (s.admin === "down" || i.shutdown) return badge("admin down", "warn");
    if (s.line === "up" && s.protocol === "up") return badge("up", "up");
    if (s.line === "up") return badge("line up, protocol down", "warn");
    return badge("down", "down");
  }

  function editInterface(dev, i) {
    const f = {};
    const form = h("div", { class: "form-stack" });
    f.description = field("Description", { value: i.description || "" });
    form.append(f.description.node);
    const switchport = isSwitch(dev) && !/^Vlan|^Loopback/.test(i.name);
    if (!switchport) {
      f.ip = field("IP address", {
        value: i.ip === null ? "" : ntoa(i.ip),
        placeholder: "blank removes the address",
      });
      f.len = field("Prefix length", { type: "number", value: i.len ?? 24, min: 1, max: 32 });
      form.append(h("div", { class: "form-grid two" }, f.ip.node, f.len.node));
    }
    if (i.name.includes(".")) {
      f.encap = field("802.1Q VLAN on this subinterface", {
        type: "number",
        value: i.encap ?? "",
        min: 1,
        max: 4094,
      });
      form.append(f.encap.node);
    }
    if (switchport) {
      f.mode = field("Port mode", {
        type: "select",
        value: i.mode === "trunk" ? "trunk" : "access",
        options: [
          ["access", "Access"],
          ["trunk", "Trunk"],
        ],
      });
      f.accessVlan = field("Access VLAN", {
        type: "number",
        value: i.accessVlan,
        min: 1,
        max: 4094,
      });
      f.nativeVlan = field("Trunk native VLAN", {
        type: "number",
        value: i.nativeVlan,
        min: 1,
        max: 4094,
      });
      f.trunkAllowed = field("Trunk allowed VLANs", {
        value: i.trunkAllowed ? i.trunkAllowed.join(",") : "all",
        hint: 'A list such as 10,20,30, or "all", or "none"',
      });
      f.portfast = field("PortFast (skip spanning-tree listening)", {
        type: "checkbox",
        value: i.portfast,
      });
      form.append(
        h("div", { class: "form-grid two" }, f.mode.node, f.accessVlan.node),
        h("div", { class: "form-grid two" }, f.nativeVlan.node, f.trunkAllowed.node),
        f.portfast.node,
      );
      if (dev.kind === "l3switch")
        form.append(
          h(
            "p",
            { class: "hint" },
            'To turn a layer 3 switch port into a routed port, use "no switchport" in the terminal.',
          ),
        );
    }
    if (isRouting(dev) && !/^Loopback/.test(i.name)) {
      f.aclIn = field("Inbound ACL", { value: i.aclIn || "", placeholder: "ACL name or number" });
      f.aclOut = field("Outbound ACL", {
        value: i.aclOut || "",
        placeholder: "ACL name or number",
      });
      f.natRole = field("NAT role", {
        type: "select",
        value: i.natRole || "",
        options: [
          ["", "None"],
          ["inside", "Inside"],
          ["outside", "Outside"],
        ],
      });
      f.ospfCost = field("OSPF cost", {
        type: "number",
        value: i.ospfCost ?? "",
        min: 1,
        hint: "Blank uses the automatic cost",
      });
      f.mtu = field("MTU", { type: "number", value: i.mtu, min: 68, max: 9216 });
      f.helper = field("Add DHCP helper address", { placeholder: "10.0.0.5" });
      form.append(
        h("div", { class: "form-grid two" }, f.aclIn.node, f.aclOut.node),
        h("div", { class: "form-grid" }, f.natRole.node, f.ospfCost.node, f.mtu.node),
        f.helper.node,
      );
    }
    f.shutdown = field("Administratively shut down", { type: "checkbox", value: i.shutdown });
    form.append(f.shutdown.node);

    dialog({
      title: `${dev.id} ${i.name}`,
      content: form,
      buttons: [
        { label: "Cancel" },
        {
          label: "Apply changes",
          kind: "primary",
          onClick: async () => {
            const body = { description: f.description.get(), shutdown: f.shutdown.get() };
            if (f.ip) {
              const txt = f.ip.get().trim();
              if (!txt) {
                if (i.ip !== null) body.ip = null;
              } else if (aton(txt) === null) {
                toast("That is not a valid IPv4 address.", "err");
                return false;
              } else if (txt !== ntoa(i.ip) || f.len.get() !== i.len) {
                body.ip = txt;
                body.len = f.len.get() ?? 24;
              }
            }
            if (f.encap && f.encap.get() !== null && f.encap.get() !== i.encap)
              body.encap = f.encap.get();
            if (f.mode) {
              body.mode = f.mode.get();
              body.accessVlan = f.accessVlan.get() ?? 1;
              body.nativeVlan = f.nativeVlan.get() ?? 1;
              body.portfast = f.portfast.get();
              const raw = f.trunkAllowed.get().trim().toLowerCase();
              body.trunkAllowed =
                raw === "all" || raw === ""
                  ? null
                  : raw === "none"
                    ? []
                    : raw
                        .split(",")
                        .map((x) => Number(x.trim()))
                        .filter((x) => Number.isInteger(x));
            }
            if (f.aclIn) {
              body.aclIn = f.aclIn.get().trim() || null;
              body.aclOut = f.aclOut.get().trim() || null;
              body.natRole = f.natRole.get() || null;
              body.ospfCost = f.ospfCost.get();
              if (body.ospfCost === null) delete body.ospfCost;
              if (f.mtu.get() && f.mtu.get() !== i.mtu) body.mtu = f.mtu.get();
              if (f.helper.get().trim()) body.helper = f.helper.get().trim();
            }
            const res = await attempt(
              () =>
                put(
                  `/projects/${ctx.projectId()}/devices/${encodeURIComponent(dev.id)}/interfaces/${encodeURIComponent(i.name)}`,
                  body,
                ),
              { ok: `${shortIf(i.name)} updated` },
            );
            if (!res) return false;
            await ctx.refresh({ quiet: true });
            return true;
          },
        },
      ],
    });
  }

  // ---------------------------------------------------------------- read-only summary of what the device knows
  function summarySection(dev, view) {
    const rows = [];
    if (isRouting(dev) || isSwitch(dev)) rows.push(["Routing", view.ipRouting ? "enabled" : "off"]);
    if (view.ospf) rows.push(["OSPF", `process ${view.ospf.pid ?? ""}`.trim()]);
    if (view.rip) rows.push(["RIP", "enabled"]);
    if (isSwitch(dev) && view.stp)
      rows.push(["Spanning tree", `${view.stp.mode}${view.stp.enabled === false ? " (off)" : ""}`]);
    if (view.nat?.rules?.length) rows.push(["NAT rules", view.nat.rules.length]);
    if (view.acls && Object.keys(view.acls).length)
      rows.push(["Access lists", Object.keys(view.acls).join(", ")]);
    if (view.routes?.length) rows.push(["Static routes", view.routes.length]);
    if (view.dnsServer?.enabled)
      rows.push(["DNS server", `${view.dnsServer.records.length} records`]);
    if (view.configHash) rows.push(["Config hash", h("code", null, view.configHash)]);
    return h(
      "div",
      { class: "sec" },
      h("h3", null, "Configuration summary"),
      rows.length
        ? kv(rows)
        : h("p", { class: "muted small" }, "Nothing configured beyond defaults."),
      !isHost(dev)
        ? h(
            "div",
            { class: "btn-row", style: { marginTop: "8px" } },
            h(
              "button",
              { class: "btn sm", type: "button", onclick: () => showRunningConfig(dev) },
              "View running config",
            ),
          )
        : null,
    );
  }

  async function showRunningConfig(dev) {
    const res = await attempt(() =>
      get(`/projects/${ctx.projectId()}/devices/${encodeURIComponent(dev.id)}/running-config`),
    );
    if (!res) return;
    dialog({
      title: `${dev.id} running configuration`,
      wide: true,
      content: h(
        "div",
        null,
        res.unsaved
          ? callout(
              "warn",
              "This configuration is not saved to startup. A reload would lose the changes.",
            )
          : callout("good", "Matches the saved startup configuration."),
        h(
          "pre",
          {
            class: "mono",
            style: {
              marginTop: "10px",
              background: "var(--paper-2)",
              padding: "10px",
              borderRadius: "6px",
            },
          },
          res.text,
        ),
      ),
      buttons: [
        {
          label: "Copy",
          onClick: () => {
            copyText(res.text);
            return false;
          },
        },
        { label: "Close", kind: "primary" },
      ],
    });
  }

  return { node, update };
}
