import { svc, f } from "../../core/define.mjs";
import {
  need,
  ip2n,
  n2ip,
  maskOf,
  maskLen,
  parseCidr,
  inNet,
  cidrStr,
  round,
  sum,
  rng,
  sha,
  VErr,
} from "../../core/util.mjs";
export default svc({
  id: "IPL-005",
  lab: "IPLAB",
  title: "VLAN planning & configuration checker",
  summary:
    "Audits a VLAN plan: ID ranges, duplicate names, undefined VLANs on access/trunk ports and native-VLAN mismatches across trunk links.",
  fields: [
    f("vlans", "json", [
      { id: 10, name: "STAFF" },
      { id: 20, name: "LAB" },
      { id: 20, name: "GUEST" },
      { id: 1003, name: "TOKEN" },
    ]),
    f("ports", "json", [
      { sw: "SW1", port: "Fa0/1", mode: "access", vlan: 10 },
      { sw: "SW1", port: "Fa0/2", mode: "access", vlan: 30 },
      { sw: "SW1", port: "Gi0/1", mode: "trunk", native: 1, allowed: [10, 20, 40] },
      { sw: "SW2", port: "Gi0/1", mode: "trunk", native: 99, allowed: [10, 20] },
    ]),
    f("links", "json", [{ a: "SW1:Gi0/1", b: "SW2:Gi0/1" }]),
  ],
  run(i) {
    const issues = [],
      ids = new Map(),
      names = new Map();
    const add = (sev, code, msg) => issues.push({ sev, code, msg });
    for (const v of i.vlans) {
      if (!Number.isInteger(v.id) || v.id < 1 || v.id > 4094)
        add("error", "VLAN_RANGE", `VLAN ${v.id} outside 1-4094`);
      else if (v.id >= 1002 && v.id <= 1005)
        add("error", "VLAN_RESERVED", `VLAN ${v.id} is reserved (1002-1005)`);
      if (ids.has(v.id))
        add("error", "VLAN_DUP_ID", `VLAN ID ${v.id} defined twice (${ids.get(v.id)} / ${v.name})`);
      ids.set(v.id, v.name);
      const n = String(v.name).toUpperCase();
      if (names.has(n)) add("warn", "VLAN_DUP_NAME", `Name ${n} reused`);
      names.set(n, v.id);
    }
    const defined = (id) => id === 1 || ids.has(id),
      members = {};
    for (const p of i.ports) {
      const key = `${p.sw}:${p.port}`;
      if (p.mode === "access") {
        if (!defined(p.vlan))
          add("error", "ACCESS_UNDEFINED_VLAN", `${key} assigned to undefined VLAN ${p.vlan}`);
        (members[p.vlan] ||= []).push(key);
      } else if (p.mode === "trunk") {
        for (const v of p.allowed || [])
          if (!defined(v)) add("warn", "TRUNK_UNDEFINED_VLAN", `${key} allows undefined VLAN ${v}`);
        if ((p.native ?? 1) !== 1)
          add("info", "NATIVE_NON_DEFAULT", `${key} native VLAN is ${p.native}`);
      } else add("error", "PORT_MODE", `${key} mode must be access or trunk`);
    }
    const byKey = Object.fromEntries(i.ports.map((p) => [`${p.sw}:${p.port}`, p]));
    for (const l of i.links) {
      const A = byKey[l.a],
        B = byKey[l.b];
      if (!A || !B) {
        add("error", "LINK_ENDPOINT", `Link ${l.a} <-> ${l.b} has an undefined port`);
        continue;
      }
      if (A.mode !== B.mode)
        add("error", "LINK_MODE_MISMATCH", `${l.a} is ${A.mode} but ${l.b} is ${B.mode}`);
      if (A.mode === "trunk" && B.mode === "trunk") {
        if ((A.native ?? 1) !== (B.native ?? 1))
          add(
            "error",
            "NATIVE_MISMATCH",
            `Native VLAN mismatch ${A.native ?? 1} vs ${B.native ?? 1} on ${l.a} <-> ${l.b}`,
          );
        const a = new Set(A.allowed || []),
          b = new Set(B.allowed || []);
        const only = [...a].filter((x) => !b.has(x)).concat([...b].filter((x) => !a.has(x)));
        if (only.length)
          add(
            "warn",
            "ALLOWED_MISMATCH",
            `VLANs ${only.join(",")} allowed on one side only of ${l.a} <-> ${l.b}`,
          );
      }
    }
    return { ok: !issues.some((x) => x.sev === "error"), issues, membership: members };
  },
});
