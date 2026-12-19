// Ready-made lab topologies. Every template is assembled by cabling devices and then running real configuration text through
// the CLI emulator (the same path a learner takes), so a template is also a regression test for the configuration engine.
import { ip2n, need } from "./addr.mjs";
import { emptyTopology, addDevice, connect, validateTopology } from "./topology.mjs";
import { Network, newRuntime } from "./sim.mjs";
import { applyConfigText } from "./cli.mjs";

const dev = (kind, id, x, y) => ({ kind, id, x, y });

const assemble = (name, scope, spec) => {
  const topo = emptyTopology(name);
  topo.scope = scope;
  for (const d of spec.devices) addDevice(topo, d.kind, d.id, { pos: { x: d.x, y: d.y } });
  for (const [a, ia, b, ib, opts] of spec.links)
    connect(topo, { dev: a, ifc: ia }, { dev: b, ifc: ib }, opts || {});
  const net = new Network(topo, newRuntime(), {});
  const errors = [];
  for (const [id, text] of Object.entries(spec.configs || {})) {
    const r = applyConfigText(net, id, text);
    for (const e of r.errors) errors.push({ device: id, ...e });
  }
  for (const [id, h] of Object.entries(spec.hosts || {})) {
    const d = topo.devices[id];
    const nic = d.interfaces.Ethernet0;
    if (h.dhcp) {
      d.host.dhcpClient = true;
      continue;
    }
    nic.ip = ip2n(h.ip);
    nic.len = h.len ?? 24;
    d.host.gateway = h.gw ? ip2n(h.gw) : null;
    d.host.dns = (h.dns || []).map(ip2n);
  }
  need(
    errors.length === 0,
    `Template "${name}" has configuration errors: ${JSON.stringify(errors)}`,
  );
  const v = validateTopology(topo);
  need(v.ok, `Template "${name}" is invalid: ${JSON.stringify(v.errors)}`);
  topo.notes = spec.notes || "";
  return topo;
};

const up = (ifc, ip, mask, extra = "") =>
  `interface ${ifc}\n ip address ${ip} ${mask}\n${extra} no shutdown\n`;

export const TEMPLATE_CATALOGUE = {
  blank: {
    title: "Blank canvas",
    level: "any",
    topics: [],
    summary: "Empty project: add devices and cables yourself.",
  },
  "two-lan-router": {
    title: "Two LANs and a router",
    level: "beginner",
    topics: ["addressing", "default gateway", "ARP", "ping"],
    summary:
      "Two switched LANs joined by one router. The classic first lab: gateways, ARP, TTL and ping.",
  },
  "vlan-trunk": {
    title: "VLANs, trunks and router-on-a-stick",
    level: "beginner",
    topics: ["VLAN", "802.1Q", "inter-VLAN routing"],
    summary:
      "Two switches carrying three VLANs over a trunk, routed by a router with sub-interfaces.",
  },
  "static-routing": {
    title: "Static routing with a default route",
    level: "beginner",
    topics: ["static routes", "default route", "next hop"],
    summary: "Hub and two spokes joined with /30 links. Learners add the static routes.",
  },
  "ospf-triangle": {
    title: "OSPF triangle with failover",
    level: "intermediate",
    topics: ["OSPF", "cost", "ECMP", "convergence"],
    summary:
      "Three routers in a triangle running single-area OSPF. Break a link and watch the path change.",
  },
  "ospf-multiarea": {
    title: "Multi-area OSPF with an ABR",
    level: "advanced",
    topics: ["OSPF areas", "ABR", "inter-area routes", "E2"],
    summary:
      "Backbone plus two areas, an ABR between them and a default route injected by an ASBR.",
  },
  "rip-chain": {
    title: "RIPv2 chain",
    level: "beginner",
    topics: ["RIP", "hop count", "split horizon", "convergence"],
    summary: "Four routers in a line running RIPv2; the far LAN is 3 hops away.",
  },
  "nat-edge": {
    title: "Internet edge with PAT and DHCP",
    level: "intermediate",
    topics: ["NAT", "PAT", "DHCP", "ACL"],
    summary: "Inside LAN with DHCP, a PAT router and a public web server on the outside.",
  },
  "dhcp-relay": {
    title: "Central DHCP with relay agent",
    level: "intermediate",
    topics: ["DHCP", "relay", "helper-address"],
    summary:
      "Clients in one VLAN get addresses from a DHCP server in another subnet through a relay.",
  },
  "acl-dmz": {
    title: "Firewall with DMZ",
    level: "intermediate",
    topics: ["ACL", "stateful firewall", "DMZ"],
    summary: "Stateful firewall with inside, DMZ and outside zones, and an ACL policy to complete.",
  },
  "stp-triangle": {
    title: "Spanning tree triangle",
    level: "intermediate",
    topics: ["STP", "root bridge", "port roles", "loops"],
    summary:
      "Three switches in a loop. Elect the root, read the port roles, then disable STP to see a storm.",
  },
  "campus-l3": {
    title: "Campus core with layer 3 switches",
    level: "advanced",
    topics: ["SVI", "L3 switch", "OSPF", "VLAN"],
    summary:
      "Two core L3 switches with SVIs, access switches and user VLANs, OSPF between the cores and the edge router.",
  },
  "fhrp-gateway": {
    title: "Redundant gateway with HSRP",
    level: "advanced",
    topics: ["HSRP", "virtual IP", "tracking", "failover"],
    summary:
      "Two routers share a virtual gateway for the user LAN; each has its own uplink to the core. Fail the active router and watch the standby take over.",
  },
  "dns-services": {
    title: "DNS and web services",
    level: "beginner",
    topics: ["DNS", "HTTP", "name resolution"],
    summary:
      "A DNS server with records, a web server and clients that resolve names before connecting.",
  },
};

const SPECS = {
  blank: () => ({ devices: [], links: [] }),

  "two-lan-router": () => ({
    devices: [
      dev("router", "R1", 320, 80),
      dev("switch", "SW1", 160, 200),
      dev("switch", "SW2", 480, 200),
      dev("pc", "PC1", 80, 320),
      dev("pc", "PC2", 240, 320),
      dev("pc", "PC3", 400, 320),
      dev("server", "SRV1", 560, 320),
    ],
    links: [
      ["R1", "Gi0/0", "SW1", "Gi0/1"],
      ["R1", "Gi0/1", "SW2", "Gi0/1"],
      ["PC1", "Ethernet0", "SW1", "Fa0/1"],
      ["PC2", "Ethernet0", "SW1", "Fa0/2"],
      ["PC3", "Ethernet0", "SW2", "Fa0/1"],
      ["SRV1", "Ethernet0", "SW2", "Fa0/2"],
    ],
    configs: {
      R1: `hostname R1\n${up("Gi0/0", "192.168.10.1", "255.255.255.0", " description LAN A\n")}${up("Gi0/1", "192.168.20.1", "255.255.255.0", " description LAN B\n")}`,
    },
    hosts: {
      PC1: { ip: "192.168.10.11", gw: "192.168.10.1" },
      PC2: { ip: "192.168.10.12", gw: "192.168.10.1" },
      PC3: { ip: "192.168.20.11", gw: "192.168.20.1" },
      SRV1: { ip: "192.168.20.50", gw: "192.168.20.1" },
    },
    notes:
      "LAN A 192.168.10.0/24, LAN B 192.168.20.0/24. Try: ping across, show arp, traceroute, then break the gateway on PC1.",
  }),

  "vlan-trunk": () => ({
    devices: [
      dev("router", "R1", 300, 60),
      dev("switch", "SW1", 160, 180),
      dev("switch", "SW2", 440, 180),
      dev("pc", "SALES1", 60, 300),
      dev("pc", "ENG1", 200, 300),
      dev("pc", "SALES2", 400, 300),
      dev("pc", "ENG2", 540, 300),
    ],
    links: [
      ["R1", "Gi0/0", "SW1", "Gi0/1"],
      ["SW1", "Gi0/2", "SW2", "Gi0/1"],
      ["SALES1", "Ethernet0", "SW1", "Fa0/1"],
      ["ENG1", "Ethernet0", "SW1", "Fa0/2"],
      ["SALES2", "Ethernet0", "SW2", "Fa0/1"],
      ["ENG2", "Ethernet0", "SW2", "Fa0/2"],
    ],
    configs: {
      R1: `hostname R1\ninterface Gi0/0\n no shutdown\ninterface Gi0/0.10\n encapsulation dot1q 10\n ip address 10.10.10.1 255.255.255.0\ninterface Gi0/0.20\n encapsulation dot1q 20\n ip address 10.10.20.1 255.255.255.0\n`,
      SW1: `hostname SW1\nvlan 10\n name SALES\nvlan 20\n name ENGINEERING\ninterface Gi0/1\n switchport mode trunk\ninterface Gi0/2\n switchport mode trunk\ninterface Fa0/1\n switchport mode access\n switchport access vlan 10\ninterface Fa0/2\n switchport mode access\n switchport access vlan 20\n`,
      SW2: `hostname SW2\nvlan 10\n name SALES\nvlan 20\n name ENGINEERING\ninterface Gi0/1\n switchport mode trunk\ninterface Fa0/1\n switchport mode access\n switchport access vlan 10\ninterface Fa0/2\n switchport mode access\n switchport access vlan 20\n`,
    },
    hosts: {
      SALES1: { ip: "10.10.10.11", gw: "10.10.10.1" },
      SALES2: { ip: "10.10.10.12", gw: "10.10.10.1" },
      ENG1: { ip: "10.10.20.11", gw: "10.10.20.1" },
      ENG2: { ip: "10.10.20.12", gw: "10.10.20.1" },
    },
    notes:
      "VLAN 10 SALES 10.10.10.0/24, VLAN 20 ENGINEERING 10.10.20.0/24. Inter-VLAN traffic must go through R1.",
  }),

  "static-routing": () => ({
    devices: [
      dev("router", "HUB", 300, 100),
      dev("router", "SPOKE1", 100, 260),
      dev("router", "SPOKE2", 500, 260),
      dev("pc", "PC1", 100, 380),
      dev("pc", "PC2", 500, 380),
    ],
    links: [
      ["HUB", "Gi0/0", "SPOKE1", "Gi0/0"],
      ["HUB", "Gi0/1", "SPOKE2", "Gi0/0"],
      ["SPOKE1", "Gi0/1", "PC1", "Ethernet0"],
      ["SPOKE2", "Gi0/1", "PC2", "Ethernet0"],
    ],
    configs: {
      HUB: `hostname HUB\n${up("Gi0/0", "10.0.1.1", "255.255.255.252")}${up("Gi0/1", "10.0.2.1", "255.255.255.252")}`,
      SPOKE1: `hostname SPOKE1\n${up("Gi0/0", "10.0.1.2", "255.255.255.252")}${up("Gi0/1", "172.16.1.1", "255.255.255.0")}`,
      SPOKE2: `hostname SPOKE2\n${up("Gi0/0", "10.0.2.2", "255.255.255.252")}${up("Gi0/1", "172.16.2.1", "255.255.255.0")}`,
    },
    hosts: {
      PC1: { ip: "172.16.1.10", gw: "172.16.1.1" },
      PC2: { ip: "172.16.2.10", gw: "172.16.2.1" },
    },
    notes:
      "Interfaces are configured; routing is not. Add static routes on the hub for both LANs and a default route on each spoke.",
  }),

  "ospf-triangle": () => ({
    devices: [
      dev("router", "R1", 300, 80),
      dev("router", "R2", 120, 280),
      dev("router", "R3", 480, 280),
      dev("pc", "PC1", 300, 20),
      dev("pc", "PC2", 120, 380),
      dev("pc", "PC3", 480, 380),
    ],
    links: [
      ["R1", "Gi0/0", "R2", "Gi0/0"],
      ["R1", "Gi0/1", "R3", "Gi0/0"],
      ["R2", "Gi0/1", "R3", "Gi0/1"],
      ["R1", "Gi0/2", "PC1", "Ethernet0"],
      ["R2", "Gi0/2", "PC2", "Ethernet0"],
      ["R3", "Gi0/2", "PC3", "Ethernet0"],
    ],
    configs: {
      R1: `hostname R1\n${up("Gi0/0", "10.1.12.1", "255.255.255.252")}${up("Gi0/1", "10.1.13.1", "255.255.255.252")}${up("Gi0/2", "192.168.1.1", "255.255.255.0")}router ospf 1\n router-id 1.1.1.1\n network 10.1.12.0 0.0.0.3 area 0\n network 10.1.13.0 0.0.0.3 area 0\n network 192.168.1.0 0.0.0.255 area 0\n passive-interface Gi0/2\n`,
      R2: `hostname R2\n${up("Gi0/0", "10.1.12.2", "255.255.255.252")}${up("Gi0/1", "10.1.23.1", "255.255.255.252")}${up("Gi0/2", "192.168.2.1", "255.255.255.0")}router ospf 1\n router-id 2.2.2.2\n network 10.1.12.0 0.0.0.3 area 0\n network 10.1.23.0 0.0.0.3 area 0\n network 192.168.2.0 0.0.0.255 area 0\n passive-interface Gi0/2\n`,
      R3: `hostname R3\n${up("Gi0/0", "10.1.13.2", "255.255.255.252")}${up("Gi0/1", "10.1.23.2", "255.255.255.252")}${up("Gi0/2", "192.168.3.1", "255.255.255.0")}router ospf 1\n router-id 3.3.3.3\n network 10.1.13.0 0.0.0.3 area 0\n network 10.1.23.0 0.0.0.3 area 0\n network 192.168.3.0 0.0.0.255 area 0\n passive-interface Gi0/2\n`,
    },
    hosts: {
      PC1: { ip: "192.168.1.10", gw: "192.168.1.1" },
      PC2: { ip: "192.168.2.10", gw: "192.168.2.1" },
      PC3: { ip: "192.168.3.10", gw: "192.168.3.1" },
    },
    notes:
      "All links cost 1 (reference bandwidth 100 Mbps, gigabit ports). Raise a cost or take a link down and compare the routes before and after.",
  }),

  "ospf-multiarea": () => ({
    devices: [
      dev("router", "R1", 80, 200),
      dev("router", "ABR1", 240, 200),
      dev("router", "CORE", 400, 200),
      dev("router", "ABR2", 560, 200),
      dev("router", "R5", 720, 200),
      dev("router", "EDGE", 400, 60),
      dev("pc", "PC1", 80, 320),
      dev("pc", "PC5", 720, 320),
    ],
    links: [
      ["R1", "Gi0/0", "ABR1", "Gi0/0"],
      ["ABR1", "Gi0/1", "CORE", "Gi0/0"],
      ["CORE", "Gi0/1", "ABR2", "Gi0/0"],
      ["ABR2", "Gi0/1", "R5", "Gi0/0"],
      ["CORE", "Gi0/2", "EDGE", "Gi0/0"],
      ["R1", "Gi0/1", "PC1", "Ethernet0"],
      ["R5", "Gi0/1", "PC5", "Ethernet0"],
    ],
    configs: {
      R1: `hostname R1\n${up("Gi0/0", "10.1.1.1", "255.255.255.252")}${up("Gi0/1", "172.16.1.1", "255.255.255.0")}router ospf 1\n router-id 1.1.1.1\n network 10.1.1.0 0.0.0.3 area 1\n network 172.16.1.0 0.0.0.255 area 1\n passive-interface Gi0/1\n`,
      ABR1: `hostname ABR1\n${up("Gi0/0", "10.1.1.2", "255.255.255.252")}${up("Gi0/1", "10.0.0.1", "255.255.255.252")}router ospf 1\n router-id 2.2.2.2\n network 10.1.1.0 0.0.0.3 area 1\n network 10.0.0.0 0.0.0.3 area 0\n`,
      CORE: `hostname CORE\n${up("Gi0/0", "10.0.0.2", "255.255.255.252")}${up("Gi0/1", "10.0.1.1", "255.255.255.252")}${up("Gi0/2", "10.0.9.1", "255.255.255.252")}router ospf 1\n router-id 3.3.3.3\n network 10.0.0.0 0.0.0.3 area 0\n network 10.0.1.0 0.0.0.3 area 0\n network 10.0.9.0 0.0.0.3 area 0\n`,
      ABR2: `hostname ABR2\n${up("Gi0/0", "10.0.1.2", "255.255.255.252")}${up("Gi0/1", "10.2.1.1", "255.255.255.252")}router ospf 1\n router-id 4.4.4.4\n network 10.0.1.0 0.0.0.3 area 0\n network 10.2.1.0 0.0.0.3 area 2\n`,
      R5: `hostname R5\n${up("Gi0/0", "10.2.1.2", "255.255.255.252")}${up("Gi0/1", "172.16.5.1", "255.255.255.0")}router ospf 1\n router-id 5.5.5.5\n network 10.2.1.0 0.0.0.3 area 2\n network 172.16.5.0 0.0.0.255 area 2\n passive-interface Gi0/1\n`,
      EDGE: `hostname EDGE\n${up("Gi0/0", "10.0.9.2", "255.255.255.252")}${up("Gi0/1", "203.0.113.1", "255.255.255.0")}ip route 0.0.0.0 0.0.0.0 203.0.113.254\nrouter ospf 1\n router-id 6.6.6.6\n network 10.0.9.0 0.0.0.3 area 0\n default-information originate\n`,
    },
    hosts: {
      PC1: { ip: "172.16.1.10", gw: "172.16.1.1" },
      PC5: { ip: "172.16.5.10", gw: "172.16.5.1" },
    },
    notes: "Area 1 - ABR1 - Area 0 - ABR2 - Area 2. Compare O, O IA and O*E2 routes on R1 and R5.",
  }),

  "rip-chain": () => ({
    devices: [
      dev("router", "R1", 80, 160),
      dev("router", "R2", 240, 160),
      dev("router", "R3", 400, 160),
      dev("router", "R4", 560, 160),
      dev("pc", "PC1", 80, 280),
      dev("pc", "PC4", 560, 280),
    ],
    links: [
      ["R1", "Gi0/0", "R2", "Gi0/0"],
      ["R2", "Gi0/1", "R3", "Gi0/0"],
      ["R3", "Gi0/1", "R4", "Gi0/0"],
      ["R1", "Gi0/1", "PC1", "Ethernet0"],
      ["R4", "Gi0/1", "PC4", "Ethernet0"],
    ],
    configs: {
      R1: `hostname R1\n${up("Gi0/0", "10.0.12.1", "255.255.255.0")}${up("Gi0/1", "10.0.1.1", "255.255.255.0")}router rip\n version 2\n network 10.0.0.0\n no auto-summary\n passive-interface Gi0/1\n`,
      R2: `hostname R2\n${up("Gi0/0", "10.0.12.2", "255.255.255.0")}${up("Gi0/1", "10.0.23.1", "255.255.255.0")}router rip\n version 2\n network 10.0.0.0\n no auto-summary\n`,
      R3: `hostname R3\n${up("Gi0/0", "10.0.23.2", "255.255.255.0")}${up("Gi0/1", "10.0.34.1", "255.255.255.0")}router rip\n version 2\n network 10.0.0.0\n no auto-summary\n`,
      R4: `hostname R4\n${up("Gi0/0", "10.0.34.2", "255.255.255.0")}${up("Gi0/1", "10.0.4.1", "255.255.255.0")}router rip\n version 2\n network 10.0.0.0\n no auto-summary\n passive-interface Gi0/1\n`,
    },
    hosts: { PC1: { ip: "10.0.1.10", gw: "10.0.1.1" }, PC4: { ip: "10.0.4.10", gw: "10.0.4.1" } },
    notes: "RIP metric is hop count (max 15). show ip route on R1 shows 10.0.4.0/24 at [120/3].",
  }),

  "nat-edge": () => ({
    devices: [
      dev("pc", "PC1", 60, 320),
      dev("pc", "PC2", 200, 320),
      dev("switch", "SW1", 130, 200),
      dev("router", "EDGE", 300, 100),
      dev("router", "ISP", 480, 100),
      dev("server", "WEB", 640, 100),
    ],
    links: [
      ["PC1", "Ethernet0", "SW1", "Fa0/1"],
      ["PC2", "Ethernet0", "SW1", "Fa0/2"],
      ["SW1", "Gi0/1", "EDGE", "Gi0/0"],
      ["EDGE", "Gi0/1", "ISP", "Gi0/0"],
      ["ISP", "Gi0/1", "WEB", "Ethernet0"],
    ],
    configs: {
      EDGE: `hostname EDGE\ninterface Gi0/0\n ip address 192.168.1.1 255.255.255.0\n ip nat inside\n no shutdown\ninterface Gi0/1\n ip address 198.51.100.2 255.255.255.252\n ip nat outside\n no shutdown\nip route 0.0.0.0 0.0.0.0 198.51.100.1\naccess-list 1 permit 192.168.1.0 0.0.0.255\nip nat inside source list 1 interface Gi0/1 overload\nip dhcp excluded-address 192.168.1.1 192.168.1.20\nip dhcp pool LAN\n network 192.168.1.0 255.255.255.0\n default-router 192.168.1.1\n dns-server 203.0.113.53\n`,
      ISP: `hostname ISP\n${up("Gi0/0", "198.51.100.1", "255.255.255.252")}${up("Gi0/1", "203.0.113.1", "255.255.255.0")}ip route 192.168.1.0 255.255.255.0 198.51.100.2\n`,
    },
    hosts: {
      PC1: { dhcp: true },
      PC2: { dhcp: true },
      WEB: { ip: "203.0.113.80", gw: "203.0.113.1" },
    },
    notes:
      "Run dhclient on PC1 and PC2, then curl 203.0.113.80 and read show ip nat translations on EDGE. The ISP has no route to 192.168.1.0/24 except through the NAT router.",
  }),

  "dhcp-relay": () => ({
    devices: [
      dev("router", "R1", 300, 100),
      dev("switch", "SW1", 140, 220),
      dev("switch", "SW2", 460, 220),
      dev("pc", "PC1", 80, 340),
      dev("pc", "PC2", 200, 340),
      dev("server", "DHCPSRV", 520, 340),
    ],
    links: [
      ["R1", "Gi0/0", "SW1", "Gi0/1"],
      ["R1", "Gi0/1", "SW2", "Gi0/1"],
      ["PC1", "Ethernet0", "SW1", "Fa0/1"],
      ["PC2", "Ethernet0", "SW1", "Fa0/2"],
      ["DHCPSRV", "Ethernet0", "SW2", "Fa0/1"],
    ],
    configs: {
      R1: `hostname R1\n${up("Gi0/0", "10.20.0.1", "255.255.255.0")}${up("Gi0/1", "10.99.0.1", "255.255.255.0")}`,
      DHCPSRV: `hostname DHCPSRV\nip dhcp excluded-address 10.20.0.1 10.20.0.9\nip dhcp pool CLIENTS\n network 10.20.0.0 255.255.255.0\n default-router 10.20.0.1\n dns-server 10.99.0.53\n`,
    },
    hosts: {
      PC1: { dhcp: true },
      PC2: { dhcp: true },
      DHCPSRV: { ip: "10.99.0.10", gw: "10.99.0.1" },
    },
    notes:
      "dhclient on PC1 fails until the relay is configured: interface Gi0/0 on R1 needs ip helper-address 10.99.0.10.",
  }),

  "acl-dmz": () => ({
    devices: [
      dev("pc", "USER1", 60, 280),
      dev("switch", "SW-IN", 160, 200),
      dev("firewall", "FW", 340, 120),
      dev("switch", "SW-DMZ", 340, 280),
      dev("server", "WEB", 260, 380),
      dev("server", "MAIL", 420, 380),
      dev("router", "ISP", 540, 120),
      dev("pc", "EXT", 700, 120),
    ],
    links: [
      ["USER1", "Ethernet0", "SW-IN", "Fa0/1"],
      ["SW-IN", "Gi0/1", "FW", "Gi0/1"],
      ["FW", "Gi0/2", "SW-DMZ", "Gi0/1"],
      ["WEB", "Ethernet0", "SW-DMZ", "Fa0/1"],
      ["MAIL", "Ethernet0", "SW-DMZ", "Fa0/2"],
      ["FW", "Gi0/0", "ISP", "Gi0/0"],
      ["ISP", "Gi0/1", "EXT", "Ethernet0"],
    ],
    configs: {
      FW: `hostname FW\ninterface Gi0/0\n description OUTSIDE\n ip address 198.51.100.2 255.255.255.252\n no shutdown\ninterface Gi0/1\n description INSIDE\n ip address 10.1.0.1 255.255.255.0\n no shutdown\ninterface Gi0/2\n description DMZ\n ip address 172.20.0.1 255.255.255.0\n no shutdown\nip route 0.0.0.0 0.0.0.0 198.51.100.1\n`,
      ISP: `hostname ISP\n${up("Gi0/0", "198.51.100.1", "255.255.255.252")}${up("Gi0/1", "203.0.113.1", "255.255.255.0")}ip route 10.1.0.0 255.255.255.0 198.51.100.2\nip route 172.20.0.0 255.255.255.0 198.51.100.2\n`,
    },
    hosts: {
      USER1: { ip: "10.1.0.10", gw: "10.1.0.1" },
      WEB: { ip: "172.20.0.80", gw: "172.20.0.1" },
      MAIL: { ip: "172.20.0.25", gw: "172.20.0.1" },
      EXT: { ip: "203.0.113.10", gw: "203.0.113.1" },
    },
    notes:
      "The firewall is stateful. Write ACLs on FW: outside may reach WEB on 80/443 only, inside may reach everything, DMZ may not initiate to inside. Apply them with ip access-group.",
  }),

  "stp-triangle": () => ({
    devices: [
      dev("switch", "SW1", 300, 80),
      dev("switch", "SW2", 140, 260),
      dev("switch", "SW3", 460, 260),
      dev("pc", "PC1", 300, 10),
      dev("pc", "PC2", 140, 360),
      dev("pc", "PC3", 460, 360),
    ],
    links: [
      ["SW1", "Fa0/23", "SW2", "Fa0/23"],
      ["SW1", "Fa0/24", "SW3", "Fa0/24"],
      ["SW2", "Fa0/24", "SW3", "Fa0/23"],
      ["PC1", "Ethernet0", "SW1", "Fa0/1"],
      ["PC2", "Ethernet0", "SW2", "Fa0/1"],
      ["PC3", "Ethernet0", "SW3", "Fa0/1"],
    ],
    configs: { SW1: "hostname SW1\n", SW2: "hostname SW2\n", SW3: "hostname SW3\n" },
    hosts: {
      PC1: { ip: "192.168.0.1", len: 24 },
      PC2: { ip: "192.168.0.2", len: 24 },
      PC3: { ip: "192.168.0.3", len: 24 },
    },
    notes:
      "One VLAN, one loop. Default priorities: the lowest MAC wins. Set SW2 as root with spanning-tree vlan 1 root primary, then check show spanning-tree.",
  }),

  "campus-l3": () => ({
    devices: [
      dev("router", "EDGE", 320, 20),
      dev("l3switch", "CORE1", 200, 120),
      dev("l3switch", "CORE2", 440, 120),
      dev("switch", "ACC1", 120, 260),
      dev("switch", "ACC2", 520, 260),
      dev("pc", "STAFF1", 60, 380),
      dev("pc", "GUEST1", 180, 380),
      dev("pc", "STAFF2", 460, 380),
      dev("pc", "GUEST2", 580, 380),
    ],
    links: [
      ["EDGE", "Gi0/0", "CORE1", "Gi0/24"],
      ["EDGE", "Gi0/1", "CORE2", "Gi0/24"],
      ["CORE1", "Gi0/23", "CORE2", "Gi0/23"],
      ["CORE1", "Gi0/1", "ACC1", "Gi0/1"],
      ["CORE2", "Gi0/1", "ACC2", "Gi0/1"],
      ["CORE1", "Gi0/2", "ACC2", "Gi0/2"],
      ["ACC1", "Fa0/1", "STAFF1", "Ethernet0"],
      ["ACC1", "Fa0/2", "GUEST1", "Ethernet0"],
      ["ACC2", "Fa0/1", "STAFF2", "Ethernet0"],
      ["ACC2", "Fa0/2", "GUEST2", "Ethernet0"],
    ],
    configs: {
      EDGE: `hostname EDGE\n${up("Gi0/0", "10.255.1.1", "255.255.255.252")}${up("Gi0/1", "10.255.2.1", "255.255.255.252")}router ospf 1\n router-id 9.9.9.9\n network 10.255.1.0 0.0.0.3 area 0\n network 10.255.2.0 0.0.0.3 area 0\n`,
      CORE1: `hostname CORE1\nip routing\nvlan 10\n name STAFF\nvlan 20\n name GUEST\ninterface Gi0/24\n no switchport\n ip address 10.255.1.2 255.255.255.252\n no shutdown\ninterface Gi0/23\n switchport mode trunk\ninterface Gi0/1\n switchport mode trunk\ninterface Gi0/2\n switchport mode trunk\ninterface Vlan10\n ip address 10.10.0.2 255.255.255.0\n no shutdown\ninterface Vlan20\n ip address 10.20.0.2 255.255.255.0\n no shutdown\nrouter ospf 1\n router-id 1.1.1.1\n network 10.255.1.0 0.0.0.3 area 0\n network 10.10.0.0 0.0.0.255 area 0\n network 10.20.0.0 0.0.0.255 area 0\n passive-interface Vlan10\n passive-interface Vlan20\nspanning-tree vlan 10,20 priority 4096\n`,
      CORE2: `hostname CORE2\nip routing\nvlan 10\n name STAFF\nvlan 20\n name GUEST\ninterface Gi0/24\n no switchport\n ip address 10.255.2.2 255.255.255.252\n no shutdown\ninterface Gi0/23\n switchport mode trunk\ninterface Gi0/1\n switchport mode trunk\ninterface Vlan10\n ip address 10.10.0.3 255.255.255.0\n no shutdown\ninterface Vlan20\n ip address 10.20.0.3 255.255.255.0\n no shutdown\nrouter ospf 1\n router-id 2.2.2.2\n network 10.255.2.0 0.0.0.3 area 0\n network 10.10.0.0 0.0.0.255 area 0\n network 10.20.0.0 0.0.0.255 area 0\n passive-interface Vlan10\n passive-interface Vlan20\nspanning-tree vlan 10,20 priority 8192\n`,
      ACC1: `hostname ACC1\nvlan 10\n name STAFF\nvlan 20\n name GUEST\ninterface Gi0/1\n switchport mode trunk\ninterface Fa0/1\n switchport mode access\n switchport access vlan 10\n spanning-tree portfast\ninterface Fa0/2\n switchport mode access\n switchport access vlan 20\n spanning-tree portfast\n`,
      ACC2: `hostname ACC2\nvlan 10\n name STAFF\nvlan 20\n name GUEST\ninterface Gi0/1\n switchport mode trunk\ninterface Gi0/2\n switchport mode trunk\ninterface Fa0/1\n switchport mode access\n switchport access vlan 10\n spanning-tree portfast\ninterface Fa0/2\n switchport mode access\n switchport access vlan 20\n spanning-tree portfast\n`,
    },
    hosts: {
      STAFF1: { ip: "10.10.0.11", gw: "10.10.0.2" },
      STAFF2: { ip: "10.10.0.12", gw: "10.10.0.2" },
      GUEST1: { ip: "10.20.0.11", gw: "10.20.0.2" },
      GUEST2: { ip: "10.20.0.12", gw: "10.20.0.2" },
    },
    notes:
      "VLAN 10 STAFF and VLAN 20 GUEST are routed on the core switches (SVIs). ACC2 has two uplinks, so spanning tree blocks one. Add a gateway redundancy design and an ACL that keeps GUEST away from STAFF.",
  }),

  "fhrp-gateway": () => ({
    devices: [
      dev("router", "R1", 160, 120),
      dev("router", "R2", 440, 120),
      dev("switch", "SW1", 300, 240),
      dev("pc", "PC1", 220, 360),
      dev("pc", "PC2", 380, 360),
      dev("router", "CORE", 300, 20),
      dev("server", "SRV", 300, -60),
    ],
    links: [
      ["R1", "Gi0/0", "SW1", "Gi0/1"],
      ["R2", "Gi0/0", "SW1", "Gi0/2"],
      ["PC1", "Ethernet0", "SW1", "Fa0/1"],
      ["PC2", "Ethernet0", "SW1", "Fa0/2"],
      ["R1", "Gi0/1", "CORE", "Gi0/0"],
      ["R2", "Gi0/1", "CORE", "Gi0/1"],
      ["CORE", "Gi0/2", "SRV", "Ethernet0"],
    ],
    configs: {
      R1: `hostname R1\ninterface Gi0/0\n ip address 10.50.0.2 255.255.255.0\n standby 1 ip 10.50.0.1\n standby 1 priority 110\n standby 1 preempt\n standby 1 track Gi0/1 30\n no shutdown\n${up("Gi0/1", "10.50.1.1", "255.255.255.252")}router ospf 1\n router-id 1.1.1.1\n network 10.50.0.0 0.0.0.255 area 0\n network 10.50.1.0 0.0.0.3 area 0\n passive-interface Gi0/0\n`,
      R2: `hostname R2\ninterface Gi0/0\n ip address 10.50.0.3 255.255.255.0\n standby 1 ip 10.50.0.1\n standby 1 preempt\n standby 1 track Gi0/1 30\n no shutdown\n${up("Gi0/1", "10.50.2.1", "255.255.255.252")}router ospf 1\n router-id 2.2.2.2\n network 10.50.0.0 0.0.0.255 area 0\n network 10.50.2.0 0.0.0.3 area 0\n passive-interface Gi0/0\n`,
      CORE: `hostname CORE\n${up("Gi0/0", "10.50.1.2", "255.255.255.252")}${up("Gi0/1", "10.50.2.2", "255.255.255.252")}${up("Gi0/2", "10.60.0.1", "255.255.255.0")}router ospf 1\n router-id 3.3.3.3\n network 10.50.1.0 0.0.0.3 area 0\n network 10.50.2.0 0.0.0.3 area 0\n network 10.60.0.0 0.0.0.255 area 0\n passive-interface Gi0/2\n`,
    },
    hosts: {
      PC1: { ip: "10.50.0.11", gw: "10.50.0.1" },
      PC2: { ip: "10.50.0.12", gw: "10.50.0.1" },
      SRV: { ip: "10.60.0.10", gw: "10.60.0.1" },
    },
    notes:
      "The users point at the virtual gateway 10.50.0.1. R1 (priority 110) is active, R2 is standby. show standby on both routers; then shut R1 Gi0/0 and ping again.",
  }),

  "dns-services": () => ({
    devices: [
      dev("pc", "CLIENT1", 80, 260),
      dev("pc", "CLIENT2", 220, 260),
      dev("switch", "SW1", 150, 160),
      dev("router", "R1", 320, 80),
      dev("switch", "SW2", 480, 160),
      dev("server", "DNS1", 420, 280),
      dev("server", "WWW", 560, 280),
    ],
    links: [
      ["CLIENT1", "Ethernet0", "SW1", "Fa0/1"],
      ["CLIENT2", "Ethernet0", "SW1", "Fa0/2"],
      ["SW1", "Gi0/1", "R1", "Gi0/0"],
      ["R1", "Gi0/1", "SW2", "Gi0/1"],
      ["DNS1", "Ethernet0", "SW2", "Fa0/1"],
      ["WWW", "Ethernet0", "SW2", "Fa0/2"],
    ],
    configs: {
      R1: `hostname R1\n${up("Gi0/0", "192.168.10.1", "255.255.255.0")}${up("Gi0/1", "192.168.20.1", "255.255.255.0")}`,
      DNS1: `hostname DNS1\nip dns server\nip dns record www.mau.test A 192.168.20.80\nip dns record intranet.mau.test CNAME www.mau.test\nip dns record mau.test MX mail.mau.test 10\nip dns record mail.mau.test A 192.168.20.25\n`,
    },
    hosts: {
      CLIENT1: { ip: "192.168.10.11", gw: "192.168.10.1", dns: ["192.168.20.53"] },
      CLIENT2: { ip: "192.168.10.12", gw: "192.168.10.1", dns: ["192.168.20.53"] },
      DNS1: { ip: "192.168.20.53", gw: "192.168.20.1" },
      WWW: { ip: "192.168.20.80", gw: "192.168.20.1" },
    },
    notes:
      "curl http://intranet.mau.test from CLIENT1. Then change the A record and see how the CNAME follows.",
  }),
};

export const listTemplates = () =>
  Object.entries(TEMPLATE_CATALOGUE).map(([id, t]) => ({ id, ...t }));

export const buildTemplate = (id, scope = "p") => {
  need(SPECS[id], `Unknown template "${id}"`, { templates: Object.keys(SPECS) });
  return assemble(TEMPLATE_CATALOGUE[id].title, scope, SPECS[id]());
};
