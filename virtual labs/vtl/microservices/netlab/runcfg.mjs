// Renders a device's configuration state as IOS-style text (what `show running-config` prints) and produces a stable
// hash of it for change detection. The same text can be pasted back through the CLI to rebuild the device, so
// "render -> apply" is a round trip the tests verify.
import crypto from "node:crypto";
import { n2ip, lenToMask, compareIf, formatVlanList, wildcardOf } from "./addr.mjs";
import { ruleText } from "./acl.mjs";
import { isHost, isSwitch } from "./topology.mjs";

const defaultShutdown = (d) => d.kind === "router" || d.kind === "firewall";

const renderInterface = (d, i) => {
  const out = [`interface ${i.name}`];
  const sw = isSwitch(d) && !/^Vlan/.test(i.name);
  if (i.description) out.push(` description ${i.description}`);
  if (i.encap !== null && i.encap !== undefined) out.push(` encapsulation dot1q ${i.encap}`);
  if (sw && i.mode === "routed") out.push(" no switchport");
  if (sw && i.mode === "access") {
    out.push(" switchport mode access");
    if (i.accessVlan !== 1) out.push(` switchport access vlan ${i.accessVlan}`);
  }
  if (sw && i.mode === "trunk") {
    out.push(" switchport mode trunk");
    if (i.nativeVlan !== 1) out.push(` switchport trunk native vlan ${i.nativeVlan}`);
    if (i.trunkAllowed !== null)
      out.push(
        ` switchport trunk allowed vlan ${i.trunkAllowed.length ? formatVlanList(i.trunkAllowed) : "none"}`,
      );
  }
  if (i.ip !== null && i.ip !== undefined)
    out.push(` ip address ${n2ip(i.ip)} ${lenToMask(i.len)}`);
  else if (!sw || i.mode === "routed" || /^Vlan/.test(i.name)) out.push(" no ip address");
  if (i.aclIn) out.push(` ip access-group ${i.aclIn} in`);
  if (i.aclOut) out.push(` ip access-group ${i.aclOut} out`);
  if (i.natRole) out.push(` ip nat ${i.natRole}`);
  for (const h of i.dhcpHelper) out.push(` ip helper-address ${n2ip(h)}`);
  if (i.proxyArp) out.push(" ip proxy-arp");
  if (i.fhrp) {
    if (i.fhrp.vip !== null) out.push(` standby ${i.fhrp.group} ip ${n2ip(i.fhrp.vip)}`);
    if (i.fhrp.priority !== 100) out.push(` standby ${i.fhrp.group} priority ${i.fhrp.priority}`);
    if (i.fhrp.preempt) out.push(` standby ${i.fhrp.group} preempt`);
    for (const t of i.fhrp.track || [])
      out.push(` standby ${i.fhrp.group} track ${t.ifc} ${t.decrement}`);
  }
  if (i.ospfCost) out.push(` ip ospf cost ${i.ospfCost}`);
  if (i.ospfHello !== 10) out.push(` ip ospf hello-interval ${i.ospfHello}`);
  if (i.ospfDead !== 40) out.push(` ip ospf dead-interval ${i.ospfDead}`);
  if (i.ospfPriority !== 1) out.push(` ip ospf priority ${i.ospfPriority}`);
  if (i.ospfNetworkType !== "broadcast") out.push(` ip ospf network ${i.ospfNetworkType}`);
  if (i.mtu !== 1500) out.push(` mtu ${i.mtu}`);
  if (i.bandwidthKbps) out.push(` bandwidth ${i.bandwidthKbps}`);
  const natSpeed = i.name.startsWith("FastEthernet") ? 100 : 1000;
  if (i.speedMbps !== natSpeed) out.push(` speed ${i.speedMbps}`);
  if (i.portfast) out.push(" spanning-tree portfast");
  if (i.bpduGuard) out.push(" spanning-tree bpduguard enable");
  if (i.trust) out.push(" ip dhcp snooping trust", " ip arp inspection trust");
  if (i.portSecurity.enabled) {
    out.push(" switchport port-security");
    if (i.portSecurity.max !== 1)
      out.push(` switchport port-security maximum ${i.portSecurity.max}`);
    if (i.portSecurity.violation !== "shutdown")
      out.push(` switchport port-security violation ${i.portSecurity.violation}`);
    if (i.portSecurity.sticky) out.push(" switchport port-security mac-address sticky");
    for (const m of i.portSecurity.macs)
      out.push(` switchport port-security mac-address sticky ${m}`);
  }
  if (i.shutdown !== defaultShutdown(d)) out.push(i.shutdown ? " shutdown" : " no shutdown");
  else if (i.shutdown) out.push(" shutdown");
  return out.join("\n");
};

const interfaceOrder = (a, b) => {
  const rank = (n) => (/^Loopback/.test(n) ? 0 : /^Vlan/.test(n) ? 2 : 1);
  return rank(a.name) - rank(b.name) || compareIf(a.name, b.name);
};

export const renderConfig = (d) => {
  const L = [];
  L.push("!", `hostname ${d.hostname}`, "!");
  if (d.enableSecret) L.push(`enable secret ${d.enableSecret}`, "!");
  for (const u of d.users)
    L.push(`username ${u.name} privilege ${u.privilege ?? 1} secret ${u.secret}`);
  if (d.users.length) L.push("!");
  if (isHost(d)) {
    const nic = d.interfaces.Ethernet0;
    L.push("interface Ethernet0");
    L.push(
      nic.ip !== null ? ` ip address ${n2ip(nic.ip)} ${lenToMask(nic.len)}` : " no ip address",
    );
    if (d.host.dhcpClient) L.push(" ip address dhcp");
    if (nic.shutdown) L.push(" shutdown");
    L.push("!");
    if (d.host.gateway !== null) L.push(`ip default-gateway ${n2ip(d.host.gateway)}`);
    for (const dns of d.host.dns) L.push(`ip name-server ${n2ip(dns)}`);
    if (d.services.length) {
      L.push("!");
      for (const s of d.services)
        L.push(
          `service ${s.proto} ${s.port}${s.name ? ` name ${s.name}` : ""}${s.enabled ? "" : " disabled"}`,
        );
    }
    L.push("!");
    for (const [name, p] of Object.entries(d.dhcp.pools)) {
      for (const [lo, hi] of p.excluded || [])
        L.push(
          lo === hi
            ? `ip dhcp excluded-address ${n2ip(lo)}`
            : `ip dhcp excluded-address ${n2ip(lo)} ${n2ip(hi)}`,
        );
      L.push(`ip dhcp pool ${name}`, ` network ${n2ip(p.net)} ${lenToMask(p.len)}`);
      if (p.router !== undefined) L.push(` default-router ${n2ip(p.router)}`);
      if (p.dns?.length) L.push(` dns-server ${p.dns.map(n2ip).join(" ")}`);
      L.push("!");
    }
    if (d.dnsServer.enabled) {
      L.push("ip dns server");
      for (const r of d.dnsServer.records)
        L.push(
          `ip dns record ${r.name} ${r.type} ${r.value}${r.type === "MX" ? ` ${r.pref ?? 10}` : ""}`,
        );
      for (const f of d.dnsServer.forwarders) L.push(`ip dns forwarder ${n2ip(f)}`);
      L.push("!");
    }
    L.push("end");
    return L.join("\n");
  }
  if (isSwitch(d)) {
    if (d.ipRouting) L.push("ip routing", "!");
    for (const [id, v] of Object.entries(d.vlans))
      if (Number(id) !== 1) L.push(`vlan ${id}`, ` name ${v.name}`, "!");
    if (!d.stp.enabled) L.push("no spanning-tree vlan 1-4094");
    if (d.stp.mode !== "rapid-pvst") L.push(`spanning-tree mode ${d.stp.mode}`);
    for (const [v, p] of Object.entries(d.stp.priority))
      L.push(`spanning-tree vlan ${v} priority ${p}`);
    for (const m of d.macStatic)
      L.push(`mac address-table static ${m.mac} vlan ${m.vlan} interface ${m.ifc}`);
    if (d.security.snoopingVlans.length)
      L.push(
        "ip dhcp snooping",
        `ip dhcp snooping vlan ${formatVlanList(d.security.snoopingVlans)}`,
      );
    if (d.security.dai.length) L.push(`ip arp inspection vlan ${formatVlanList(d.security.dai)}`);
    for (const b of d.security.bindings)
      L.push(`ip source binding ${b.mac} vlan ${b.vlan} ${b.ip}`);
  }
  for (const [name, p] of Object.entries(d.dhcp.pools)) {
    for (const [lo, hi] of p.excluded || [])
      L.push(
        lo === hi
          ? `ip dhcp excluded-address ${n2ip(lo)}`
          : `ip dhcp excluded-address ${n2ip(lo)} ${n2ip(hi)}`,
      );
    L.push(`ip dhcp pool ${name}`, ` network ${n2ip(p.net)} ${lenToMask(p.len)}`);
    if (p.router !== undefined) L.push(` default-router ${n2ip(p.router)}`);
    if (p.dns?.length) L.push(` dns-server ${p.dns.map(n2ip).join(" ")}`);
    if (p.leaseSec && p.leaseSec !== 86400)
      L.push(
        ` lease ${Math.floor(p.leaseSec / 86400)} ${Math.floor((p.leaseSec % 86400) / 3600)} ${Math.floor((p.leaseSec % 3600) / 60)}`,
      );
    L.push("!");
  }
  for (const i of Object.values(d.interfaces)
    .filter((x) => {
      if (/^(Vlan|Loopback)/.test(x.name) || x.name.includes(".")) return true;
      return true;
    })
    .sort(interfaceOrder)) {
    if (isSwitch(d) && /^Vlan/.test(i.name) && i.ip === null && !i.shutdown && !i.description)
      continue;
    L.push(renderInterface(d, i), "!");
  }
  if (d.dnsServer.enabled) {
    L.push("ip dns server");
    for (const r of d.dnsServer.records)
      L.push(
        `ip dns record ${r.name} ${r.type} ${r.value}${r.type === "MX" ? ` ${r.pref ?? 10}` : ""}`,
      );
    for (const f of d.dnsServer.forwarders) L.push(`ip dns forwarder ${n2ip(f)}`);
    L.push("!");
  }
  if (d.ospf) {
    L.push(`router ospf ${d.ospf.pid}`);
    if (d.ospf.routerId !== null && d.ospf.routerId !== undefined)
      L.push(` router-id ${n2ip(d.ospf.routerId)}`);
    if (d.ospf.refBandwidthMbps !== 100)
      L.push(` auto-cost reference-bandwidth ${d.ospf.refBandwidthMbps}`);
    for (const n of d.ospf.networks)
      L.push(` network ${n2ip(n.base)} ${n2ip(n.wild)} area ${n.area}`);
    for (const p of d.ospf.passive) L.push(` passive-interface ${p}`);
    if (d.ospf.defaultOriginate) L.push(" default-information originate");
    for (const [k, v] of Object.entries(d.ospf.redistribute || {}))
      if (v === true) L.push(` redistribute ${k}`);
    L.push("!");
  }
  if (d.rip) {
    L.push("router rip", ` version ${d.rip.version}`);
    for (const n of d.rip.networks) L.push(` network ${n2ip(n.net)}`);
    for (const p of d.rip.passive) L.push(` passive-interface ${p}`);
    if (!d.rip.autoSummary) L.push(" no auto-summary");
    if (d.rip.defaultOriginate) L.push(" default-information originate");
    for (const [k, v] of Object.entries(d.rip.redistribute || {}))
      if (v === true) L.push(` redistribute ${k}`);
    L.push("!");
  }
  for (const r of d.routes) {
    const dest = `${n2ip(r.net)} ${lenToMask(r.len)}`;
    L.push(
      `ip route ${dest} ${r.nextHop !== null ? n2ip(r.nextHop) : r.iface}${r.ad && r.ad !== 1 ? ` ${r.ad}` : ""}`,
    );
  }
  if (d.routes.length) L.push("!");
  if (isSwitch(d) && !d.ipRouting && d.mgmt.defaultGateway !== null)
    L.push(`ip default-gateway ${n2ip(d.mgmt.defaultGateway)}`, "!");
  for (const [name, pool] of Object.entries(d.nat.pools))
    L.push(
      `ip nat pool ${name} ${n2ip(pool.start)} ${n2ip(pool.end)} netmask ${lenToMask(pool.len)}`,
    );
  for (const r of d.nat.rules) {
    if (r.kind === "static")
      L.push(
        `ip nat inside source static ${r.proto ? `${r.proto} ` : ""}${n2ip(r.inside)}${r.port !== undefined ? ` ${r.port}` : ""} ${n2ip(r.outside)}${r.outsidePort !== undefined ? ` ${r.outsidePort}` : ""}`,
      );
    else
      L.push(
        `ip nat inside source list ${r.acl} ${r.interface ? `interface ${r.interface}` : `pool ${r.pool}`}${r.overload ? " overload" : ""}`,
      );
  }
  if (d.nat.pools && (Object.keys(d.nat.pools).length || d.nat.rules.length)) L.push("!");
  for (const [name, acl] of Object.entries(d.acls)) {
    if (/^\d+$/.test(name)) {
      for (const r of acl.rules)
        L.push(
          r.remark !== undefined
            ? `access-list ${name} remark ${r.remark}`
            : `access-list ${name} ${ruleText(r, acl.type)}`,
        );
    } else {
      L.push(`ip access-list ${acl.type} ${name}`);
      for (const r of acl.rules) L.push(` ${ruleText(r, acl.type)}`);
    }
    L.push("!");
  }
  if (d.banner) L.push(`banner motd ^${d.banner}^`, "!");
  L.push("end");
  return L.join("\n");
};

export const configHash = (d) =>
  crypto.createHash("sha256").update(renderConfig(d)).digest("hex").slice(0, 16);
