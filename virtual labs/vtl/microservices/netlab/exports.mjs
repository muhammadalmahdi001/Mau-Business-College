// Documentation exports. A network engineer's deliverable is as much paper as configuration: an inventory, a cable schedule, an IP and a
// VLAN plan, a diagram and an as-built document. All of them are generated from the live topology so they can never disagree with it.
// CSV output is protected against spreadsheet formula injection (a cell that starts with = + - @ is prefixed with an apostrophe).
import { n2ip, networkOf, cidrText, shortIf, compareIf, lenToMask, need } from "./addr.mjs";
import { isHost, isSwitch, subnetsOf, linkIndex, ifaceStatus, summarise } from "./topology.mjs";
import { renderConfig } from "./runcfg.mjs";
import { ribToJson } from "./routing.mjs";
import { lintTopology } from "./analysis.mjs";

export const csvCell = (v) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (header, rows) =>
  `${[header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;

const primaryIp = (d) => {
  const i = Object.values(d.interfaces)
    .filter((x) => x.ip !== null)
    .sort((a, b) =>
      /^Loopback/.test(a.name) ? -1 : /^Loopback/.test(b.name) ? 1 : compareIf(a.name, b.name),
    )[0];
  return i ? `${n2ip(i.ip)}/${i.len}` : "";
};

export const inventoryCsv = (topo) =>
  toCsv(
    [
      "Device",
      "Hostname",
      "Kind",
      "Primary address",
      "Interfaces",
      "Cabled",
      "Routing",
      "Services",
    ],
    Object.values(topo.devices).map((d) => {
      const cabled = topo.links.filter((l) => l.a.dev === d.id || l.b.dev === d.id).length;
      const routing = [
        d.ospf ? "OSPF" : null,
        d.rip ? "RIP" : null,
        d.routes.length ? `${d.routes.length} static` : null,
        d.ipRouting && d.kind === "l3switch" ? "ip routing" : null,
      ]
        .filter(Boolean)
        .join(" ");
      const services = [
        d.dnsServer.enabled ? "DNS" : null,
        Object.keys(d.dhcp.pools).length ? "DHCP" : null,
        d.nat.rules.length ? "NAT" : null,
        d.services
          .filter((s) => s.enabled)
          .map((s) => `${s.proto}/${s.port}`)
          .join(" ") || null,
      ]
        .filter(Boolean)
        .join(" ");
      return [
        d.id,
        d.hostname,
        d.kind,
        primaryIp(d),
        Object.keys(d.interfaces).length,
        cabled,
        routing,
        services,
      ];
    }),
  );

export const cableScheduleCsv = (topo) =>
  toCsv(
    [
      "Link",
      "A device",
      "A port",
      "B device",
      "B port",
      "Status",
      "Speed (Mb/s)",
      "Delay (ms)",
      "Loss (%)",
    ],
    topo.links.map((l) => [
      l.id,
      l.a.dev,
      l.a.ifc,
      l.b.dev,
      l.b.ifc,
      l.up ? "up" : "down",
      l.bandwidthMbps,
      l.delayMs,
      l.lossPct,
    ]),
  );

export const ipPlanCsv = (topo) => {
  const rows = [];
  for (const s of subnetsOf(topo)) {
    for (const m of s.members)
      rows.push([
        cidrText(s.net, s.len),
        lenToMask(s.len),
        m.dev,
        m.ifc,
        n2ip(m.ip),
        topo.devices[m.dev].interfaces[m.ifc].description || "",
      ]);
  }
  return toCsv(["Subnet", "Mask", "Device", "Interface", "Address", "Description"], rows);
};

export const vlanPlanCsv = (topo) => {
  const rows = [];
  const ids = new Set();
  for (const d of Object.values(topo.devices))
    if (isSwitch(d)) for (const v of Object.keys(d.vlans)) ids.add(Number(v));
  for (const v of [...ids].sort((a, b) => a - b)) {
    const defining = Object.values(topo.devices).filter((d) => isSwitch(d) && d.vlans[v]);
    const ports = defining.flatMap((d) =>
      Object.values(d.interfaces)
        .filter((i) => i.mode === "access" && i.accessVlan === v && !/^Vlan/.test(i.name))
        .map((i) => `${d.id}:${shortIf(i.name)}`),
    );
    const svis = defining
      .filter((d) => d.interfaces[`Vlan${v}`]?.ip !== null && d.interfaces[`Vlan${v}`])
      .map((d) => `${d.id} ${n2ip(d.interfaces[`Vlan${v}`].ip)}/${d.interfaces[`Vlan${v}`].len}`);
    rows.push([
      v,
      defining[0].vlans[v].name,
      defining.map((d) => d.id).join(" "),
      ports.join(" "),
      svis.join(" "),
    ]);
  }
  return toCsv(["VLAN", "Name", "Defined on", "Access ports", "Gateway (SVI)"], rows);
};

// ---------------------------------------------------------------- diagrams

const safeId = (s) => String(s).replace(/[^A-Za-z0-9_]/g, "_");

export const mermaid = (topo) => {
  const shape = {
    router: ["([", "])"],
    firewall: ["{{", "}}"],
    switch: ["[", "]"],
    l3switch: ["[[", "]]"],
    pc: ["(", ")"],
    server: ["[(", ")]"],
  };
  const lines = ["graph LR"];
  for (const d of Object.values(topo.devices)) {
    const [a, b] = shape[d.kind];
    lines.push(`  ${safeId(d.id)}${a}"${d.hostname}<br/>${d.kind}"${b}`);
  }
  for (const l of topo.links)
    lines.push(
      `  ${safeId(l.a.dev)} ${l.up ? "---" : "-.-"}|"${shortIf(l.a.ifc)} - ${shortIf(l.b.ifc)}"| ${safeId(l.b.dev)}`,
    );
  return `${lines.join("\n")}\n`;
};

export const dot = (topo) => {
  const color = {
    router: "#4c8dff",
    switch: "#35b6a5",
    l3switch: "#7a6cf0",
    pc: "#8aa0b6",
    server: "#f2b84b",
    firewall: "#ff6b6b",
  };
  const out = [
    "graph netlab {",
    '  overlap=false; splines=true; node [shape=box, style="rounded,filled", fontname="Helvetica"];',
  ];
  for (const d of Object.values(topo.devices))
    out.push(
      `  ${safeId(d.id)} [label="${d.hostname}\\n${d.kind}${primaryIp(d) ? `\\n${primaryIp(d)}` : ""}", fillcolor="${color[d.kind]}"];`,
    );
  for (const l of topo.links)
    out.push(
      `  ${safeId(l.a.dev)} -- ${safeId(l.b.dev)} [headlabel="${shortIf(l.b.ifc)}", taillabel="${shortIf(l.a.ifc)}", style=${l.up ? "solid" : "dashed"}, color="${l.up ? "#556" : "#c33"}"];`,
    );
  out.push("}");
  return `${out.join("\n")}\n`;
};

const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

export const svg = (topo) => {
  const devs = Object.values(topo.devices);
  need(devs.length > 0, "The topology has no devices to draw");
  const xs = devs.map((d) => d.pos.x);
  const ys = devs.map((d) => d.pos.y);
  const minX = Math.min(...xs) - 70;
  const minY = Math.min(...ys) - 60;
  const w = Math.max(...xs) + 70 - minX;
  const h = Math.max(...ys) + 70 - minY;
  const color = {
    router: "#4c8dff",
    switch: "#35b6a5",
    l3switch: "#7a6cf0",
    pc: "#8aa0b6",
    server: "#f2b84b",
    firewall: "#ff6b6b",
  };
  const label = {
    router: "R",
    switch: "S",
    l3switch: "L3",
    pc: "PC",
    server: "SV",
    firewall: "FW",
  };
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${w} ${h}" width="${Math.round(w)}" height="${Math.round(h)}" font-family="Helvetica, Arial, sans-serif" font-size="12">`,
    `<rect x="${minX}" y="${minY}" width="${w}" height="${h}" fill="#ffffff"/>`,
  ];
  for (const l of topo.links) {
    const a = topo.devices[l.a.dev].pos;
    const b = topo.devices[l.b.dev].pos;
    out.push(
      `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${l.up ? "#667" : "#c33"}" stroke-width="3"${l.up ? "" : ' stroke-dasharray="7 5"'}/>`,
    );
    out.push(
      `<text x="${a.x + (b.x - a.x) * 0.2}" y="${a.y + (b.y - a.y) * 0.2 - 4}" text-anchor="middle" font-size="10" fill="#445">${esc(shortIf(l.a.ifc))}</text>`,
    );
    out.push(
      `<text x="${a.x + (b.x - a.x) * 0.8}" y="${a.y + (b.y - a.y) * 0.8 - 4}" text-anchor="middle" font-size="10" fill="#445">${esc(shortIf(l.b.ifc))}</text>`,
    );
  }
  for (const d of devs) {
    out.push(
      `<g transform="translate(${d.pos.x},${d.pos.y})"><rect x="-28" y="-20" width="56" height="40" rx="8" fill="${color[d.kind]}" stroke="#223"/><text y="5" text-anchor="middle" fill="#fff" font-weight="700">${label[d.kind]}</text><text y="36" text-anchor="middle" fill="#112">${esc(d.hostname)}</text>${primaryIp(d) ? `<text y="49" text-anchor="middle" font-size="10" fill="#556">${esc(primaryIp(d))}</text>` : ""}</g>`,
    );
  }
  out.push("</svg>");
  return `${out.join("\n")}\n`;
};

// ---------------------------------------------------------------- the as-built document

export const asBuiltMarkdown = (project, net) => {
  const t = project.topology;
  const idx = linkIndex(t);
  const s = summarise(t);
  const L = [
    `# As-built documentation: ${project.name}`,
    "",
    `Generated ${new Date().toISOString()} from the live lab. Simulated clock: ${Math.round(project.runtime.clock || 0)} ms.`,
    "",
  ];
  L.push(
    "## 1. Summary",
    "",
    `${s.devices} devices (${Object.entries(s.byKind)
      .map(([k, n]) => `${n} ${k}`)
      .join(", ")}), ${s.links} links, ${s.linksDown} down.`,
    "",
  );
  L.push(
    "## 2. Device inventory",
    "",
    "| Device | Kind | Primary address | Cabled ports |",
    "|---|---|---|---|",
  );
  for (const d of Object.values(t.devices))
    L.push(`| ${d.hostname} | ${d.kind} | ${primaryIp(d) || "-"} | ${topoCabled(t, d)} |`);
  L.push("", "## 3. Cable schedule", "", "| Link | A | B | Status |", "|---|---|---|---|");
  for (const l of t.links)
    L.push(
      `| ${l.id} | ${l.a.dev} ${shortIf(l.a.ifc)} | ${l.b.dev} ${shortIf(l.b.ifc)} | ${l.up ? "up" : "DOWN"} |`,
    );
  L.push("", "## 4. IP addressing plan", "", "| Subnet | Members |", "|---|---|");
  for (const sub of subnetsOf(t))
    L.push(
      `| ${cidrText(sub.net, sub.len)} | ${sub.members.map((m) => `${m.dev} ${shortIf(m.ifc)} ${n2ip(m.ip)}`).join("<br>")} |`,
    );
  const vlans = new Map();
  for (const d of Object.values(t.devices))
    if (isSwitch(d)) for (const [v, x] of Object.entries(d.vlans)) vlans.set(Number(v), x.name);
  if (vlans.size) {
    L.push("", "## 5. VLAN plan", "", "| VLAN | Name |", "|---|---|");
    for (const [v, n] of [...vlans].sort((a, b) => a[0] - b[0])) L.push(`| ${v} | ${n} |`);
  }
  L.push("", "## 6. Routing", "");
  for (const d of Object.values(t.devices)) {
    if (isHost(d) || (isSwitch(d) && !d.ipRouting)) continue;
    const rows = ribToJson(net.rib(d.id));
    L.push(
      `### ${d.hostname}`,
      "",
      "| Prefix | Code | AD/Metric | Next hop |",
      "|---|---|---|---|",
    );
    for (const r of rows)
      L.push(
        `| ${r.prefix} | ${r.code} | ${r.ad}/${r.metric} | ${r.nextHops.map((h) => `${h.ip ?? "connected"} (${shortIf(h.interface)})`).join(", ")} |`,
      );
    L.push("");
  }
  if (net.control.ospf.segments.length) {
    L.push("### OSPF segments", "");
    for (const g of net.control.ospf.segments)
      L.push(`- Area ${g.area} ${g.prefix}: ${g.members.join(", ")}${g.dr ? ` (DR ${g.dr})` : ""}`);
    L.push("");
  }
  if (net.fhrp.groups.length) {
    L.push("### First-hop redundancy", "");
    for (const g of net.fhrp.groups)
      L.push(
        `- Virtual ${g.vip} (group ${g.group}): active ${g.active ?? "none"}, standby ${g.standby ?? "none"}`,
      );
    L.push("");
  }
  L.push("## 7. Review findings", "");
  const lint = lintTopology(t);
  if (!lint.findings.length) L.push("No findings.");
  for (const f of lint.findings.filter((x) => x.severity !== "info"))
    L.push(`- **${f.severity}** ${f.device}: ${f.message}${f.fix ? ` (fix: \`${f.fix}\`)` : ""}`);
  L.push("", "## 8. Device configurations", "");
  for (const d of Object.values(t.devices)) {
    const st = Object.values(d.interfaces)
      .filter((i) => idx.has(`${d.id}|${i.name}`))
      .map((i) => `${shortIf(i.name)} ${ifaceStatus(t, d, i, idx).line}`)
      .join(", ");
    L.push(
      `### ${d.hostname}`,
      "",
      st ? `Cabled interfaces: ${st}` : "",
      "",
      "```",
      renderConfig(d),
      "```",
      "",
    );
  }
  return `${L.join("\n")}\n`;
};

const topoCabled = (t, d) => t.links.filter((l) => l.a.dev === d.id || l.b.dev === d.id).length;

export const EXPORTS = {
  inventory: {
    type: "text/csv; charset=utf-8",
    ext: "csv",
    build: (p) => inventoryCsv(p.topology),
  },
  cables: {
    type: "text/csv; charset=utf-8",
    ext: "csv",
    build: (p) => cableScheduleCsv(p.topology),
  },
  "ip-plan": { type: "text/csv; charset=utf-8", ext: "csv", build: (p) => ipPlanCsv(p.topology) },
  vlans: { type: "text/csv; charset=utf-8", ext: "csv", build: (p) => vlanPlanCsv(p.topology) },
  mermaid: { type: "text/plain; charset=utf-8", ext: "mmd", build: (p) => mermaid(p.topology) },
  dot: { type: "text/vnd.graphviz; charset=utf-8", ext: "dot", build: (p) => dot(p.topology) },
  svg: { type: "image/svg+xml", ext: "svg", build: (p) => svg(p.topology) },
  documentation: {
    type: "text/markdown; charset=utf-8",
    ext: "md",
    build: (p, net) => asBuiltMarkdown(p, net),
  },
};
