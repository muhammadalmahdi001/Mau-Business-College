# NETLAB: packet-level network simulation lab

NETLAB is the second deep lab of the VTL, after AILAB. It is the lab for the networking units of the ICT curriculum: addressing and
subnetting, switching and VLANs, routing, network services, network security and troubleshooting. It is an independent microservice
(`microservices/netlab`, port 4400) exposed through the core proxy exactly like AILAB:

| Path | Purpose |
|---|---|
| `/api/v1/netlab/*` | REST API (about 90 endpoints, bearer-token auth, roles student / trainer / admin) |
| `/netlab/ui` | the lab console (canvas, terminals, packet trace, captures, analysis, scenarios, exams, trainer views) |
| `/ws/netlab` | realtime: a trainer watching a project sees the learner's operations, configuration changes and gradings live |

Run: `npm run netlab` (standalone) and `VTL_NETLAB_URL=http://127.0.0.1:4400` for the core. Tests: `npm run test:netlab`.
Configuration: `NET_PORT`, `NET_DATA`, `NET_USER_QUOTA_MB`, `NET_MAX_PROJECTS`, `NET_MAX_EVENTS`, rate-limit variables (see `config.mjs`).

## What it simulates (the engine)

Everything is a timed event on one discrete-event clock. Frames travel over links with their configured delay, bandwidth and loss.

* **Layer 2:** MAC learning, ageing, unknown-unicast and broadcast flooding, 802.1Q access and trunk ports, native VLAN, allowed-VLAN
  lists, per-VLAN spanning tree (root election, port roles, blocking, path cost by speed), port security (shutdown / restrict / protect),
  DHCP snooping and dynamic ARP inspection. With STP off a physical loop produces a real broadcast storm, cut off by the event budget and
  reported with the loop's location.
* **Layer 3:** ARP with retries and timeouts, longest-prefix routing, TTL, ICMP errors (TTL exceeded, net / host unreachable, admin
  prohibited, fragmentation needed with the real next-hop MTU), fragmentation and reassembly, ECMP, proxy ARP, router-on-a-stick,
  layer 3 switches with SVIs and routed ports.
* **Routing protocols:** connected, static (recursive next hops, floating routes, exit-interface routes), RIPv2 (synchronous
  Bellman-Ford rounds, split horizon, 15-hop limit, redistribution), OSPF (adjacency checks for area / timers / subnet / network type /
  MTU / duplicate router id, DR and BDR election, router and network LSA graph, Dijkstra per area with equal-cost paths, inter-area
  routes through ABRs, E2 external routes, default-information originate).
* **First-hop redundancy (HSRP):** virtual IP and MAC, priority election, preempt, interface tracking, takeover with gratuitous ARP.
* **Services:** DHCP server and relay (exclusions, sticky leases, exhaustion, NAK, declined addresses), DNS server (A, CNAME chains,
  MX, TXT, PTR, wildcard, NXDOMAIN versus empty answer, forwarding), NAT (static, dynamic pool, PAT) and a stateful firewall with
  session tracking, standard and extended ACLs with first-match evaluation and counters, TCP services and a small HTTP server.
* **Wire format:** every frame can be encoded to real bytes (Ethernet, 802.1Q, ARP, IPv4 with a correct header checksum, ICMP, UDP and TCP
  with pseudo-header checksums, DHCP, DNS) and written as a libpcap file that Wireshark opens. Captures are analysed (protocol hierarchy,
  conversations, ARP conflicts, bad checksums, unanswered SYNs, retransmissions) and filtered with a display-filter subset.

## What learners and trainers can do

* **Build:** 14 ready-made templates, or cable a topology by hand; configure through an IOS-style CLI (modes, abbreviations, `no` forms,
  `?`, Tab, `do`, config preview and diff before applying) or a PC/server shell (`ifconfig`, `ping`, `traceroute`, `nslookup`, `curl`,
  `dhclient`, `service`).
* **Test:** ping, traceroute, TCP / HTTP, DNS, DHCP with a hop-by-hop trace that can be replayed on the canvas; ARP spoofing and MAC
  flooding exercises that are stopped by the matching layer 2 defences.
* **Troubleshoot:** 17 guided scenarios with injected faults, progressive hints (5 % penalty each), automatic marking by 22 check types
  that run real traffic on a private copy of the lab. Every scenario ships a reference solution that the test-suite proves works.
* **Review:** health report, IPAM audit, VLSM planner, subnet calculator, route summarisation, ACL tester with shadow analysis,
  redundancy (single points of failure), failure impact (what breaks, what reroutes), reachability matrix, capacity analysis
  (max-min fair sharing, bottlenecks, queueing delay), configuration lint, compliance packs with automatic remediation, syslog.
* **Document:** inventory, cable schedule, IP plan and VLAN plan as CSV (formula-injection safe), Mermaid, Graphviz and SVG diagrams, and a
  full as-built Markdown report, all generated from the live topology.
* **Practise:** a seeded subnetting generator (subnet, masks, which-subnet, summarisation, host-to-prefix, binary) with automatic marking, a worked
  solution for every mistake and per-learner statistics.
* **Teach:** trainers author new scenarios (the service refuses any that cannot be solved or are already solved), build timed exams
  (deadline, no hints, auto-submit, locked labs, gradebook CSV), watch learners live, and read per-scenario statistics.

## Design notes

* `microservices/_common/{store,hub,codec}.mjs` now hold the persistence, realtime hub and codec helpers that used to live inside AILAB;
  AILAB re-exports them, so both labs share one implementation (the AILAB test-suite passes unchanged).
* Routing, ACL analysis, graph articulation, config diff and unified diff reuse the core libraries (`core/lib/aclbox`, `graph`, `devconfig`, `diff`).
* The simulator is deterministic (seeded loss, per-lab probe ids), so a trace is reproducible and tests assert exact numbers.
* Marking and read-only views run on copies of the lab and never change it.

## Known limits

Not simulated: IPv6, EtherChannel/LACP, BGP, EIGRP, wireless, MPLS/VPN, real link-state flooding timers (OSPF converges instantly;
dead-timer delays are reported as notes), QoS queuing (capacity analysis uses a steady-state fluid model). The browser UI could not be
exercised in this environment (no browser): it is syntax-checked and served by the tests, but its interactions are untested.

## Console (new frontend)

`/netlab/ui` is a full single-page console served by this service (and proxied by the core at the same path).
It signs in from the portal session automatically, because both pages share `sessionStorage['vtl-token']` on one origin.
Opened on its own, it asks for a token. Under `VTL_BASE_PATH` it derives its API and socket paths from its own address.
Screens: dashboard, lab library, templates, projects, progress, practice, exams, calculators, reference, and trainer screens
for overview, learners, scenario authoring, exam administration, the compliance baseline and the audit log.
The workspace has the topology canvas, inspector and a dock of terminal, traffic, tables, captures, configuration, analysis,
documentation, notes, lab brief and history. See `FRONTEND_NOTES.md`.
