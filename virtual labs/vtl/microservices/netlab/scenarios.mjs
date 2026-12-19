// Guided labs. A scenario = a template + (optionally) injected faults + objectives that are marked automatically + hints.
// Every scenario carries a reference solution; the test-suite applies it and requires that the checks go from failing to
// passing, so a scenario that cannot be completed (or is already complete) can never ship.
import { need, clone } from "./addr.mjs";
import { buildTemplate } from "./templates.mjs";
import { applyFault } from "./faults.mjs";
import { Network, newRuntime } from "./sim.mjs";
import { applyConfigText, HostShell } from "./cli.mjs";
import { runChecks, validateCheck } from "./checks.mjs";
import { sanitiseTopology } from "./authoring.mjs";

const C = (id, title, type, rest = {}) => ({ id, title, type, points: rest.points ?? 2, ...rest });

export const SCENARIOS = [
  {
    id: "N01-first-contact",
    title: "First contact: why can PC1 not reach the server?",
    level: "beginner",
    minutes: 15,
    template: "two-lan-router",
    topics: ["default gateway", "ping", "ARP"],
    briefing:
      "PC1 and the SRV1 web server sit in different LANs joined by R1. PC1 cannot reach SRV1 although PC3, in the same LAN as the server, can. Find and fix the fault.",
    faults: [{ type: "wrong-gateway", host: "PC1", gw: "192.168.10.2" }],
    objectives: [
      C("o1", "PC1 reaches SRV1", "reachable", { from: "PC1", to: "SRV1" }),
      C("o2", "PC2 reaches SRV1", "reachable", { from: "PC2", to: "SRV1", points: 1 }),
      C("o3", "PC1 can load the web page", "tcp-open", {
        from: "PC1",
        to: "SRV1",
        port: 80,
        http: true,
      }),
    ],
    hints: [
      "Can PC1 reach its own gateway? Try ping 192.168.10.1.",
      "Compare the gateway shown by ifconfig with the router address.",
      "ip gateway 192.168.10.1",
    ],
    solution: [{ device: "PC1", shell: ["ip gateway 192.168.10.1"] }],
  },
  {
    id: "N02-vlan-trunk",
    title: "One VLAN dead between two switches",
    level: "beginner",
    minutes: 20,
    template: "vlan-trunk",
    topics: ["VLAN", "trunk", "show interfaces trunk"],
    briefing:
      "Sales users work on both floors, and Engineering users too. Since this morning the two Engineering PCs cannot talk to each other. Sales is fine.",
    faults: [{ type: "trunk-vlan-removed", device: "SW1", ifc: "GigabitEthernet0/2", vlan: 20 }],
    objectives: [
      C("o1", "ENG1 reaches ENG2", "reachable", { from: "ENG1", to: "ENG2" }),
      C("o2", "Sales still works", "reachable", { from: "SALES1", to: "SALES2", points: 1 }),
      C("o3", "Trunk carries VLAN 20", "trunk-allows", {
        device: "SW1",
        ifc: "GigabitEthernet0/2",
        vlan: 20,
        points: 1,
      }),
    ],
    hints: [
      "Only VLAN 20 is broken. What is specific to a VLAN between switches?",
      "show interfaces trunk on SW1",
      "switchport trunk allowed vlan add 20",
    ],
    solution: [
      { device: "SW1", config: "interface Gi0/2\n switchport trunk allowed vlan add 20\n" },
    ],
  },
  {
    id: "N03-intervlan",
    title: "Inter-VLAN routing is down",
    level: "beginner",
    minutes: 20,
    template: "vlan-trunk",
    topics: ["router on a stick", "sub-interface", "shutdown"],
    briefing:
      "Sales and Engineering can reach their own VLAN but not each other. The router-on-a-stick has stopped routing.",
    faults: [{ type: "interface-shutdown", device: "R1", ifc: "GigabitEthernet0/0" }],
    objectives: [
      C("o1", "SALES1 reaches ENG1", "reachable", { from: "SALES1", to: "ENG1" }),
      C("o2", "ENG2 reaches SALES2", "reachable", { from: "ENG2", to: "SALES2" }),
    ],
    hints: [
      "Both VLANs depend on the same physical router port.",
      "show ip interface brief on R1",
      "no shutdown on the parent interface",
    ],
    solution: [{ device: "R1", config: "interface Gi0/0\n no shutdown\n" }],
  },
  {
    id: "N04-static-routes",
    title: "Build the routes of a hub and spoke WAN",
    level: "beginner",
    minutes: 25,
    template: "static-routing",
    topics: ["static routes", "default route", "next hop"],
    briefing:
      "The links are up and addressed but nothing routes. Make PC1 and PC2 reach each other using static routes only. Spokes should use a default route towards the hub.",
    faults: [],
    objectives: [
      C("o1", "PC1 reaches PC2", "reachable", { from: "PC1", to: "PC2" }),
      C("o2", "PC2 reaches PC1", "reachable", { from: "PC2", to: "PC1" }),
      C("o3", "Spoke 1 uses a default route", "route", {
        device: "SPOKE1",
        prefix: "0.0.0.0/0",
        code: "S*",
        points: 1,
      }),
      C("o4", "Hub knows spoke 2 LAN", "route", {
        device: "HUB",
        prefix: "172.16.2.0/24",
        via: "10.0.2.2",
        points: 1,
      }),
    ],
    hints: [
      "Each router only knows its connected networks.",
      "The hub needs one route per spoke LAN; spokes can send everything to the hub.",
      "ip route 172.16.1.0 255.255.255.0 10.0.1.2 on HUB",
    ],
    solution: [
      {
        device: "HUB",
        config:
          "ip route 172.16.1.0 255.255.255.0 10.0.1.2\nip route 172.16.2.0 255.255.255.0 10.0.2.2\n",
      },
      { device: "SPOKE1", config: "ip route 0.0.0.0 0.0.0.0 10.0.1.1\n" },
      { device: "SPOKE2", config: "ip route 0.0.0.0 0.0.0.0 10.0.2.1\n" },
    ],
  },
  {
    id: "N05-ospf-adjacency",
    title: "OSPF neighbour will not come up",
    level: "intermediate",
    minutes: 25,
    template: "ospf-triangle",
    topics: ["OSPF", "hello", "dead interval", "adjacency"],
    briefing:
      "R2 has lost its neighbour on the R1 link. PC2 still reaches PC1, but only the long way round. Restore the direct adjacency.",
    faults: [{ type: "ospf-hello-mismatch", device: "R2", ifc: "GigabitEthernet0/0", hello: 5 }],
    objectives: [
      C("o1", "R1 and R2 are OSPF neighbours", "ospf-neighbors", {
        device: "R1",
        neighbor: "R2",
        min: 2,
      }),
      C("o2", "PC2 reaches PC1", "reachable", { from: "PC2", to: "PC1" }),
      C("o3", "PC2 uses the direct link", "path-via", {
        from: "PC2",
        to: "PC1",
        avoid: "R3",
        points: 1,
      }),
    ],
    hints: [
      "show ip ospf neighbor on R1: who is missing?",
      "Timers must match on both ends of a link.",
      "no ip ospf hello-interval / no ip ospf dead-interval on R2 Gi0/0",
    ],
    solution: [
      {
        device: "R2",
        config: "interface Gi0/0\n no ip ospf hello-interval\n no ip ospf dead-interval\n",
      },
    ],
  },
  {
    id: "N06-ospf-cost",
    title: "Steer traffic with OSPF cost",
    level: "intermediate",
    minutes: 20,
    template: "ospf-triangle",
    topics: ["OSPF cost", "path selection"],
    briefing:
      "Traffic from R1 to the R3 LAN currently takes the direct link. Management wants it to go via R2. Change only costs on R1.",
    faults: [],
    objectives: [
      C("o1", "R1 reaches R3 LAN via R2 only", "route", {
        device: "R1",
        prefix: "192.168.3.0/24",
        onlyVia: "10.1.12.2",
      }),
      C("o2", "PC1 still reaches PC3", "reachable", { from: "PC1", to: "PC3" }),
    ],
    hints: [
      "show ip route 192.168.3.0 on R1: which next hop?",
      "Cost is per interface and counted on the outgoing side.",
      "ip ospf cost 10 on R1 Gi0/1",
    ],
    solution: [{ device: "R1", config: "interface Gi0/1\n ip ospf cost 10\n" }],
  },
  {
    id: "N07-multiarea",
    title: "Area mismatch at the ABR",
    level: "advanced",
    minutes: 30,
    template: "ospf-multiarea",
    topics: ["OSPF areas", "ABR", "inter-area routes"],
    briefing: "Area 2 users cannot reach Area 1 any more. The change window notes mention ABR2.",
    faults: [
      { type: "ospf-area-mismatch", device: "ABR2", net: "10.2.1.0", wild: "0.0.0.3", area: 3 },
    ],
    objectives: [
      C("o1", "PC5 reaches PC1", "reachable", { from: "PC5", to: "PC1" }),
      C("o2", "R5 learns Area 1 as inter-area", "route", {
        device: "R5",
        prefix: "172.16.1.0/24",
        code: "O",
      }),
      C("o3", "R5 has a default route from the ASBR", "route", {
        device: "R5",
        prefix: "0.0.0.0/0",
        code: "O*E2",
        points: 1,
      }),
    ],
    hints: [
      "show ip ospf neighbor on ABR2 and R5.",
      "Both ends of ABR2-R5 must agree on the area.",
      "Put network 10.2.1.0 back in area 2.",
    ],
    solution: [
      {
        device: "ABR2",
        config:
          "router ospf 1\n no network 10.2.1.0 0.0.0.3 area 3\n network 10.2.1.0 0.0.0.3 area 2\n",
      },
    ],
  },
  {
    id: "N08-rip",
    title: "RIP routes stop half way",
    level: "beginner",
    minutes: 20,
    template: "rip-chain",
    topics: ["RIP", "passive-interface"],
    briefing: "PC4 cannot be reached from PC1. R1 learns nothing beyond R2.",
    faults: [],
    mutate: (topo) => {
      topo.devices.R2.rip.passive.push("GigabitEthernet0/1");
      return {
        type: "rip-passive",
        title: "passive interface on a transit link",
        symptom: "R3 and R4 networks never reach R1.",
        cause: "R2 Gi0/1 is passive: it receives but never advertises.",
        hints: [
          "show ip protocols on R2.",
          "A passive interface sends no updates.",
          "no passive-interface Gi0/1 in router rip.",
        ],
      };
    },
    objectives: [
      C("o1", "PC1 reaches PC4", "reachable", { from: "PC1", to: "PC4" }),
      C("o2", "R1 sees 10.0.4.0/24 at 3 hops", "route", {
        device: "R1",
        prefix: "10.0.4.0/24",
        code: "R",
        metric: 3,
      }),
    ],
    hints: [
      "show ip route on R1 and R2: where do routes stop?",
      "show ip protocols on R2",
      "no passive-interface GigabitEthernet0/1",
    ],
    solution: [{ device: "R2", config: "router rip\n no passive-interface Gi0/1\n" }],
  },
  {
    id: "N09-pat",
    title: "Private hosts cannot reach the Internet",
    level: "intermediate",
    minutes: 25,
    template: "nat-edge",
    topics: ["NAT", "PAT", "DHCP"],
    briefing:
      "Hosts get addresses by DHCP but cannot reach the web server at 203.0.113.80. Traffic from the router itself works.",
    faults: [{ type: "nat-role-removed", device: "EDGE", ifc: "GigabitEthernet0/0" }],
    prepare: (net) => {
      new HostShell(net, "PC1").exec("dhclient");
    },
    objectives: [
      C("o1", "PC1 loads the web page", "tcp-open", {
        from: "PC1",
        to: "WEB",
        port: 80,
        http: true,
      }),
      C("o2", "EDGE holds PAT translations", "nat-active", {
        device: "EDGE",
        min: 1,
        needsTraffic: true,
        points: 1,
      }),
    ],
    hints: [
      "show ip nat translations on EDGE.",
      "NAT needs both an inside and an outside interface.",
      "interface Gi0/0 -> ip nat inside",
    ],
    solution: [{ device: "EDGE", config: "interface Gi0/0\n ip nat inside\n" }],
    afterSolutionTraffic: [{ from: "PC1", to: "203.0.113.80", port: 80 }],
  },
  {
    id: "N10-dhcp-relay",
    title: "DHCP across subnets",
    level: "intermediate",
    minutes: 20,
    template: "dhcp-relay",
    topics: ["DHCP", "relay"],
    briefing:
      "The DHCP server is in another subnet. Clients PC1 and PC2 must obtain addresses from it.",
    faults: [],
    prepare: (net) => {
      new HostShell(net, "PC1").exec("dhclient -r");
    },
    objectives: [
      C("o1", "Relay configured on R1", "config-contains", {
        device: "R1",
        regex: "ip helper-address 10\\.99\\.0\\.10",
      }),
      C("o2", "PC1 obtains an address", "dhcp-bound", { host: "PC1", needsDhcp: true }),
      C("o3", "PC2 obtains an address", "dhcp-bound", { host: "PC2", needsDhcp: true, points: 1 }),
    ],
    hints: [
      "DHCP discovers are broadcasts: routers do not forward them.",
      "The router must relay them to the server.",
      "ip helper-address 10.99.0.10 on R1 Gi0/0",
    ],
    solution: [{ device: "R1", config: "interface Gi0/0\n ip helper-address 10.99.0.10\n" }],
    afterSolutionTraffic: [{ dhcp: "PC1" }, { dhcp: "PC2" }],
  },
  {
    id: "N11-firewall-policy",
    title: "Write the DMZ firewall policy",
    level: "intermediate",
    minutes: 40,
    template: "acl-dmz",
    topics: ["ACL", "stateful firewall", "DMZ"],
    briefing:
      "Policy: the Internet may reach the web server on tcp/80 only; inside users may go anywhere; the DMZ may not start connections to the inside or reach the mail server from outside.",
    faults: [],
    objectives: [
      C("o1", "Internet reaches the web server (http)", "tcp-open", {
        from: "EXT",
        to: "WEB",
        port: 80,
        http: true,
      }),
      C("o2", "Internet cannot ssh to the web server", "tcp-blocked", {
        from: "EXT",
        to: "WEB",
        port: 22,
      }),
      C("o3", "Internet cannot reach the mail server", "reachable", {
        from: "EXT",
        to: "MAIL",
        expect: false,
      }),
      C("o4", "Inside user browses the web server", "tcp-open", {
        from: "USER1",
        to: "WEB",
        port: 80,
        http: true,
      }),
      C("o5", "Inside user reaches the Internet", "reachable", { from: "USER1", to: "EXT" }),
      C("o6", "DMZ cannot start connections to the inside", "reachable", {
        from: "WEB",
        to: "USER1",
        expect: false,
      }),
    ],
    hints: [
      "Where should a filter sit: close to the source or the destination?",
      "The firewall is stateful: replies to permitted flows return on their own.",
      "Apply ACLs inbound on Gi0/0 (outside) and Gi0/2 (DMZ).",
    ],
    solution: [
      {
        device: "FW",
        config:
          "ip access-list extended FROM-OUTSIDE\n permit tcp any host 172.20.0.80 eq 80\n deny ip any any\nip access-list extended FROM-DMZ\n deny ip 172.20.0.0 0.0.0.255 10.1.0.0 0.0.0.255\n permit ip any any\ninterface Gi0/0\n ip access-group FROM-OUTSIDE in\ninterface Gi0/2\n ip access-group FROM-DMZ in\n",
      },
    ],
  },
  {
    id: "N12-stp-root",
    title: "Choose the root bridge",
    level: "intermediate",
    minutes: 20,
    template: "stp-triangle",
    topics: ["STP", "root bridge", "priority"],
    briefing:
      "SW2 sits in the middle of the building and carries the most traffic. Make it the root bridge for VLAN 1 and confirm that exactly one port blocks.",
    faults: [],
    objectives: [
      C("o1", "SW2 is the root for VLAN 1", "stp-root", { device: "SW2", vlan: 1 }),
      C("o2", "One port blocks", "stp-blocking", { vlan: 1, min: 1 }),
      C("o3", "PC1 reaches PC3", "reachable", { from: "PC1", to: "PC3", points: 1 }),
    ],
    hints: [
      "show spanning-tree on each switch: who is root now?",
      "The lowest priority wins; the default is 32768.",
      "spanning-tree vlan 1 priority 4096 on SW2",
    ],
    solution: [{ device: "SW2", config: "spanning-tree vlan 1 priority 4096\n" }],
  },
  {
    id: "N13-storm",
    title: "Broadcast storm on the access layer",
    level: "intermediate",
    minutes: 20,
    template: "stp-triangle",
    topics: ["STP", "broadcast storm", "loop"],
    briefing: "Users report the whole floor is crawling. Switch lights are all solid green.",
    faults: [
      { type: "stp-disabled", device: "SW1" },
      { type: "stp-disabled", device: "SW2" },
      { type: "stp-disabled", device: "SW3" },
    ],
    objectives: [
      C("o1", "No layer 2 loop remains", "no-l2-loop", {}),
      C("o2", "PC1 reaches PC3", "reachable", { from: "PC1", to: "PC3" }),
    ],
    hints: [
      "Try ping from PC1: does the simulator report a storm?",
      "show spanning-tree on a switch.",
      "spanning-tree vlan 1 on every switch",
    ],
    solution: [
      { device: "SW1", config: "spanning-tree vlan 1\n" },
      { device: "SW2", config: "spanning-tree vlan 1\n" },
      { device: "SW3", config: "spanning-tree vlan 1\n" },
    ],
  },
  {
    id: "N14-campus-gateway",
    title: "Gateway SVI is down in the campus",
    level: "advanced",
    minutes: 30,
    template: "campus-l3",
    topics: ["SVI", "L3 switch", "OSPF", "redundancy"],
    briefing:
      "STAFF users cannot leave their VLAN. CORE1 used to be their gateway. Restore service; the better fix keeps CORE1 as the gateway.",
    faults: [{ type: "interface-shutdown", device: "CORE1", ifc: "Vlan10" }],
    objectives: [
      C("o1", "STAFF1 reaches the edge router", "reachable", { from: "STAFF1", to: "10.255.1.1" }),
      C("o2", "STAFF1 reaches GUEST2 via routing", "reachable", { from: "STAFF1", to: "GUEST2" }),
      C("o3", "CORE1 SVI for VLAN 10 is up", "interface", {
        device: "CORE1",
        ifc: "Vlan10",
        up: true,
        points: 1,
      }),
    ],
    hints: [
      "show ip interface brief on CORE1: is Vlan10 up?",
      "An SVI is up only if the VLAN exists and has an active port.",
      "interface Vlan10 -> no shutdown",
    ],
    solution: [{ device: "CORE1", config: "interface Vlan10\n no shutdown\n" }],
  },
  {
    id: "N15-dns",
    title: "The website name points to the wrong server",
    level: "beginner",
    minutes: 15,
    template: "dns-services",
    topics: ["DNS", "A record", "CNAME"],
    briefing: "Users can ping the web server by address but intranet.mau.test shows an error page.",
    faults: [
      { type: "dns-wrong-record", server: "DNS1", name: "www.mau.test", value: "192.168.20.81" },
    ],
    objectives: [
      C("o1", "Name resolves to the web server", "dns-resolves", {
        from: "CLIENT1",
        name: "intranet.mau.test",
        address: "192.168.20.80",
      }),
      C("o2", "Web page loads by name", "tcp-open", {
        from: "CLIENT1",
        to: "WWW",
        port: 80,
        http: true,
        points: 1,
      }),
    ],
    hints: [
      "nslookup intranet.mau.test on CLIENT1: which address?",
      "Compare it with the real address of WWW.",
      "Fix the A record on DNS1.",
    ],
    solution: [
      {
        device: "DNS1",
        config: "no ip dns record www.mau.test A\nip dns record www.mau.test A 192.168.20.80\n",
      },
    ],
  },
  {
    id: "N16-port-security",
    title: "Lock down an access port",
    level: "intermediate",
    minutes: 15,
    template: "two-lan-router",
    topics: ["port security", "MAC flooding"],
    briefing:
      "The audit found switch ports that accept any number of MAC addresses. Secure SW1 Fa0/1: one MAC, shut the port on violation.",
    faults: [],
    objectives: [
      C("o1", "Port security on SW1 Fa0/1", "port-security", {
        device: "SW1",
        ifc: "FastEthernet0/1",
        maxAllowed: 1,
        violation: "shutdown",
      }),
      C("o2", "The user still works", "reachable", { from: "PC1", to: "SRV1", points: 1 }),
    ],
    hints: [
      "Port security belongs on access ports.",
      "switchport mode access first, then switchport port-security.",
      "switchport port-security maximum 1; violation shutdown",
    ],
    solution: [
      {
        device: "SW1",
        config:
          "interface Fa0/1\n switchport mode access\n switchport port-security\n switchport port-security maximum 1\n switchport port-security violation shutdown\n",
      },
    ],
  },
  {
    id: "N17-hsrp-tracking",
    title: "The uplink failed but the gateway did not move",
    level: "advanced",
    minutes: 30,
    template: "fhrp-gateway",
    topics: ["HSRP", "interface tracking", "failover"],
    briefing:
      "R1 is the active HSRP gateway. Its uplink to the core has failed, yet users cannot reach the server: R1 still owns the virtual gateway and drops their traffic. R2 has a working uplink. Make the gateway move on its own.",
    faults: [{ type: "link-down", link: "L5" }],
    mutate: (topo) => {
      topo.devices.R1.interfaces["GigabitEthernet0/0"].fhrp.track = [];
      return {
        type: "hsrp-no-tracking",
        title: "HSRP without uplink tracking",
        symptom: "R1 keeps the virtual gateway although it has no path to the core.",
        cause:
          "R1 does not track its uplink, so its HSRP priority never drops when the uplink fails.",
        hints: [],
      };
    },
    objectives: [
      C("o1", "PC1 reaches the server", "reachable", { from: "PC1", to: "SRV" }),
      C("o2", "R2 serves the virtual gateway while R1 has no uplink", "fhrp-active", {
        device: "R2",
        group: 1,
      }),
      C("o3", "R1 tracks its uplink", "config-contains", {
        device: "R1",
        regex: "standby 1 track GigabitEthernet0/1",
        points: 1,
      }),
    ],
    hints: [
      "show standby on R1 and R2: who is active, with which priority?",
      "R1 loses nothing on its LAN port, so nothing lowers its priority.",
      "standby 1 track Gi0/1 30 on R1 (110 - 30 = 80, below R2 at 100)",
    ],
    solution: [{ device: "R1", config: "interface Gi0/0\n standby 1 track Gi0/1 30\n" }],
  },
];

// Custom (trainer-authored) scenarios plug in through a provider {list() -> scenario[], get(id) -> scenario | null} that each service
// instance passes explicitly, so two instances in one process never see each other's scenarios.
export const allScenarios = (provider = null) => [
  ...SCENARIOS,
  ...(provider ? provider.list() : []),
];

export const getScenario = (id, provider = null) => {
  const s = SCENARIOS.find((x) => x.id === id) || (provider ? provider.get(id) : null);
  need(s, `Unknown scenario "${id}"`, { scenarios: allScenarios(provider).map((x) => x.id) });
  return s;
};

export const listScenarios = (provider = null) =>
  allScenarios(provider).map((s) => ({
    id: s.id,
    title: s.title,
    level: s.level,
    minutes: s.minutes,
    template: s.template,
    topics: s.topics,
    objectives: s.objectives.length,
    points: s.objectives.reduce((t, o) => t + o.points, 0),
    custom: !!s.custom,
  }));

// Build the broken network a learner starts with. Returns {topology, runtime, faults}.
export const instantiate = (id, scope = "p", provider = null) => {
  const s = getScenario(id, provider);
  const topo = s.topologyDoc
    ? sanitiseTopology(s.topologyDoc, scope)
    : buildTemplate(s.template, scope);
  const faults = [];
  for (const f of s.faults) faults.push(applyFault(topo, f));
  if (s.mutate) faults.push(s.mutate(topo));
  const rt = newRuntime();
  if (s.prepare) {
    const net = new Network(topo, rt, {});
    s.prepare(net);
    net.run();
    net.rt.clock = Math.max(net.rt.clock, net.now);
  }
  return { scenario: s, topology: topo, runtime: rt, faults };
};

export const publicScenario = (s, { includeSolution = false } = {}) => ({
  id: s.id,
  title: s.title,
  level: s.level,
  minutes: s.minutes,
  template: s.template,
  topics: s.topics,
  briefing: s.briefing,
  custom: !!s.custom,
  author: s.author ?? null,
  objectives: s.objectives.map((o) => ({ id: o.id, title: o.title, points: o.points })),
  hintCount: s.hints.length,
  ...(includeSolution ? { solution: s.solution, hints: s.hints } : {}),
});

// Apply the reference solution to a topology/runtime (used for trainer preview and for the automatic tests).
export const applySolution = (topo, rt, s) => {
  const net = new Network(topo, rt, {});
  for (const step of s.solution) {
    if (step.config) {
      const r = applyConfigText(net, step.device, step.config);
      need(
        r.errors.length === 0,
        `Solution for ${s.id} failed on ${step.device}: ${JSON.stringify(r.errors)}`,
      );
    }
    for (const cmd of step.shell || []) new HostShell(net, step.device).exec(cmd);
  }
  for (const t of s.afterSolutionTraffic || []) {
    if (t.dhcp) {
      new HostShell(net, t.dhcp).exec("dhclient");
      continue;
    }
    new HostShell(net, t.from).exec(`curl ${t.to}${t.port && t.port !== 80 ? `:${t.port}` : ""}`);
  }
  net.invalidate();
  return net;
};

export const gradeScenario = (s, topo, rt) => runChecks(topo, rt, s.objectives);

export const validateScenarios = () => {
  const seen = new Set();
  for (const s of SCENARIOS) {
    need(!seen.has(s.id), `Duplicate scenario id ${s.id}`);
    seen.add(s.id);
    for (const o of s.objectives) validateCheck(o);
    need(s.hints.length >= 2, `${s.id} needs at least two hints`);
  }
  return true;
};

export const cloneScenarioState = (st) => clone(st);
