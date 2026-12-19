// Configuration recipes: fill in a small form, get the exact commands, preview what would change, then apply.
// Each recipe's build() returns plain configuration text in the same syntax the terminal accepts.
import { ntoa, maskText, isSwitch, isRouting, physicalInterfaces, KIND_LABEL } from "./netutil.js";

const list = (text) =>
  String(text || "")
    .split(/[\s,]+/)
    .map((x) => x.trim())
    .filter(Boolean);
const num = (v, fallback) =>
  Number.isFinite(Number(v)) && v !== "" && v !== null ? Number(v) : fallback;

/** Prefix text such as 192.168.10.0/24 into network and dotted mask. */
function splitPrefix(text) {
  const m = String(text)
    .trim()
    .match(/^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/);
  if (!m) return null;
  return {
    network: m[1],
    len: Number(m[2]),
    mask: maskText(Number(m[2])),
    wildcard: ntoa(~((0xffffffff << (32 - Number(m[2]))) >>> 0) >>> 0),
  };
}

const portField = (
  label = "Ports",
  hint = "Port names separated by commas, such as FastEthernet0/1, FastEthernet0/2",
) => ({ key: "ports", label, type: "ports", hint });
const ifaceField = (key = "ifc", label = "Interface") => ({ key, label, type: "interface" });

export const RECIPES = [
  {
    id: "vlan-access",
    title: "VLAN with access ports",
    applies: (d) => isSwitch(d),
    blurb: "Create a VLAN, name it, and put ports into it as access ports.",
    fields: [
      { key: "id", label: "VLAN number", type: "number", value: 10 },
      { key: "name", label: "VLAN name", type: "text", value: "SALES" },
      portField("Access ports"),
    ],
    build: (v) =>
      [
        `vlan ${num(v.id, 10)}`,
        ` name ${v.name || `VLAN${num(v.id, 10)}`}`,
        "!",
        ...list(v.ports).flatMap((p) => [
          `interface ${p}`,
          " switchport mode access",
          ` switchport access vlan ${num(v.id, 10)}`,
          " no shutdown",
          "!",
        ]),
      ].join("\n"),
  },
  {
    id: "trunk",
    title: "Trunk port",
    applies: (d) => isSwitch(d),
    blurb: "Carry several VLANs between switches, or to a router doing inter-VLAN routing.",
    fields: [
      ifaceField("ifc", "Trunk port"),
      {
        key: "allowed",
        label: "Allowed VLANs",
        type: "text",
        value: "10,20",
        hint: "Comma separated",
      },
      { key: "native", label: "Native VLAN", type: "number", value: 1 },
    ],
    build: (v) =>
      [
        `interface ${v.ifc}`,
        " switchport mode trunk",
        ` switchport trunk allowed vlan ${list(v.allowed).join(",")}`,
        ` switchport trunk native vlan ${num(v.native, 1)}`,
        " no shutdown",
      ].join("\n"),
  },
  {
    id: "svi",
    title: "Switch virtual interface (gateway on a layer 3 switch)",
    applies: (d) => d.kind === "l3switch",
    blurb: "Give a VLAN an IP address on a layer 3 switch and turn on routing.",
    fields: [
      { key: "vlan", label: "VLAN number", type: "number", value: 10 },
      { key: "ip", label: "Address", type: "text", value: "192.168.10.1" },
      { key: "prefix", label: "Prefix length", type: "number", value: 24 },
    ],
    build: (v) =>
      [
        "ip routing",
        `interface Vlan${num(v.vlan, 10)}`,
        ` ip address ${v.ip} ${maskText(num(v.prefix, 24))}`,
        " no shutdown",
      ].join("\n"),
  },
  {
    id: "subinterface",
    title: "Router on a stick (subinterface)",
    applies: (d) => isRouting(d) && d.kind !== "l3switch",
    blurb:
      "One router port serves several VLANs through 802.1Q subinterfaces. The switch side must be a trunk.",
    fields: [
      ifaceField("ifc", "Physical interface"),
      { key: "vlan", label: "VLAN number", type: "number", value: 10 },
      { key: "ip", label: "Gateway address", type: "text", value: "192.168.10.1" },
      { key: "prefix", label: "Prefix length", type: "number", value: 24 },
    ],
    build: (v) =>
      [
        `interface ${v.ifc}`,
        " no shutdown",
        "!",
        `interface ${v.ifc}.${num(v.vlan, 10)}`,
        ` encapsulation dot1Q ${num(v.vlan, 10)}`,
        ` ip address ${v.ip} ${maskText(num(v.prefix, 24))}`,
      ].join("\n"),
  },
  {
    id: "static-route",
    title: "Static route",
    applies: (d) => isRouting(d),
    blurb: "Send traffic for a network to a next hop. Use 0.0.0.0/0 for a default route.",
    fields: [
      { key: "prefix", label: "Destination network", type: "text", value: "192.168.20.0/24" },
      { key: "via", label: "Next hop address", type: "text", value: "10.0.0.2" },
      { key: "ad", label: "Administrative distance (optional)", type: "number", value: "" },
    ],
    build: (v) => {
      const p = splitPrefix(v.prefix);
      return p
        ? `ip route ${p.network} ${p.mask} ${v.via}${v.ad ? ` ${num(v.ad, 1)}` : ""}`
        : "! enter the destination as 192.168.20.0/24";
    },
  },
  {
    id: "ospf",
    title: "OSPF",
    applies: (d) => isRouting(d),
    blurb:
      "Advertise networks in one area. Interfaces whose addresses fall in a network statement join OSPF.",
    fields: [
      { key: "pid", label: "Process number", type: "number", value: 1 },
      { key: "rid", label: "Router ID (optional)", type: "text", value: "" },
      {
        key: "networks",
        label: "Networks to advertise",
        type: "text",
        value: "10.0.12.0/30, 192.168.10.0/24",
        hint: "Prefixes separated by commas",
      },
      { key: "area", label: "Area", type: "number", value: 0 },
      {
        key: "passive",
        label: "Passive interfaces",
        type: "text",
        value: "",
        hint: "Interfaces that should not form neighbours, such as the LAN side",
      },
    ],
    build: (v) =>
      [
        `router ospf ${num(v.pid, 1)}`,
        ...(v.rid ? [` router-id ${v.rid}`] : []),
        ...list(v.networks).map((n) => {
          const p = splitPrefix(n);
          return p
            ? ` network ${p.network} ${p.wildcard} area ${num(v.area, 0)}`
            : ` ! cannot read ${n}`;
        }),
        ...list(v.passive).map((i) => ` passive-interface ${i}`),
      ].join("\n"),
  },
  {
    id: "dhcp",
    title: "DHCP server pool",
    applies: (d) => isRouting(d),
    blurb: "Hand out addresses on a LAN, keeping the first few for fixed devices.",
    fields: [
      { key: "name", label: "Pool name", type: "text", value: "LAN10" },
      { key: "prefix", label: "Network", type: "text", value: "192.168.10.0/24" },
      { key: "gateway", label: "Default gateway", type: "text", value: "192.168.10.1" },
      { key: "dns", label: "DNS server", type: "text", value: "" },
      { key: "exFrom", label: "Keep free from", type: "text", value: "192.168.10.1" },
      { key: "exTo", label: "Keep free to", type: "text", value: "192.168.10.10" },
    ],
    build: (v) => {
      const p = splitPrefix(v.prefix);
      if (!p) return "! enter the network as 192.168.10.0/24";
      return [
        `ip dhcp excluded-address ${v.exFrom} ${v.exTo}`,
        `ip dhcp pool ${v.name}`,
        ` network ${p.network} ${p.mask}`,
        ` default-router ${v.gateway}`,
        ...(v.dns ? [` dns-server ${v.dns}`] : []),
      ].join("\n");
    },
  },
  {
    id: "nat",
    title: "NAT overload (many inside hosts, one outside address)",
    applies: (d) => isRouting(d),
    blurb: "Translate inside addresses to the outside interface address.",
    fields: [
      { key: "inside", label: "Inside interface", type: "interface" },
      { key: "outside", label: "Outside interface", type: "interface" },
      {
        key: "prefix",
        label: "Inside network to translate",
        type: "text",
        value: "192.168.10.0/24",
      },
      { key: "acl", label: "Access list number", type: "number", value: 1 },
    ],
    build: (v) => {
      const p = splitPrefix(v.prefix);
      if (!p) return "! enter the inside network as 192.168.10.0/24";
      return [
        `access-list ${num(v.acl, 1)} permit ${p.network} ${p.wildcard}`,
        "!",
        `interface ${v.inside}`,
        " ip nat inside",
        "!",
        `interface ${v.outside}`,
        " ip nat outside",
        "!",
        `ip nat inside source list ${num(v.acl, 1)} interface ${v.outside} overload`,
      ].join("\n");
    },
  },
  {
    id: "acl",
    title: "Extended access list on an interface",
    applies: (d) => isRouting(d),
    blurb: "Permit one service to one host, block the rest, and apply the list inbound.",
    fields: [
      { key: "name", label: "List name", type: "text", value: "WEB-ONLY" },
      { key: "server", label: "Server address", type: "text", value: "192.168.20.50" },
      { key: "port", label: "Permitted TCP port", type: "number", value: 80 },
      ifaceField("ifc", "Apply inbound on"),
      { key: "log", label: "Log denied packets", type: "checkbox", value: false },
    ],
    build: (v) =>
      [
        `ip access-list extended ${v.name}`,
        ` permit tcp any host ${v.server} eq ${num(v.port, 80)}`,
        ` deny ip any any${v.log ? " log" : ""}`,
        "!",
        `interface ${v.ifc}`,
        ` ip access-group ${v.name} in`,
      ].join("\n"),
  },
  {
    id: "port-security",
    title: "Port security",
    applies: (d) => isSwitch(d),
    blurb: "Limit how many devices an access port will learn and what happens on a violation.",
    fields: [
      portField("Access ports"),
      { key: "max", label: "Maximum MAC addresses", type: "number", value: 1 },
      {
        key: "violation",
        label: "On violation",
        type: "select",
        options: ["shutdown", "restrict", "protect"],
        value: "shutdown",
      },
      {
        key: "sticky",
        label: "Learn addresses automatically (sticky)",
        type: "checkbox",
        value: false,
      },
    ],
    build: (v) =>
      list(v.ports)
        .flatMap((p) => [
          `interface ${p}`,
          " switchport mode access",
          " switchport port-security",
          ` switchport port-security maximum ${num(v.max, 1)}`,
          ` switchport port-security violation ${v.violation}`,
          ...(v.sticky ? [" switchport port-security mac-address sticky"] : []),
          "!",
        ])
        .join("\n"),
  },
  {
    id: "description",
    title: "Describe interfaces",
    applies: () => true,
    blurb:
      "Document what each cable is for. Descriptions show up in the inspector and the cable schedule.",
    fields: [
      ifaceField("ifc", "Interface"),
      { key: "text", label: "Description", type: "text", value: "to the core switch" },
    ],
    build: (v) => [`interface ${v.ifc}`, ` description ${v.text}`].join("\n"),
  },
];

export function recipesFor(device) {
  return RECIPES.filter((r) => r.applies(device));
}

export const interfaceNames = (device) => physicalInterfaces(device).map((i) => i.name);
