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
  id: "IPL-002",
  lab: "IPLAB",
  title: "IP addressing workbench",
  summary:
    "Validates a host IPv4 configuration (address, mask, gateway, DNS) and reports every fault with a fix hint.",
  fields: [
    f("ip", "text", "192.168.10.255"),
    f("mask", "text", "255.255.255.0"),
    f("gateway", "text", "192.168.11.1"),
    f("dns", "text", "8.8.8.8, 192.168.10.300"),
  ],
  run(i) {
    const len = maskLen(i.mask),
      m = maskOf(len),
      ip = ip2n(i.ip),
      net = (ip & m) >>> 0,
      b = (net | (~m >>> 0)) >>> 0,
      issues = [];
    const add = (code, msg, fix) => issues.push({ code, msg, fix });
    if (len < 31 && ip === net)
      add(
        "HOST_IS_NETWORK_ADDRESS",
        "Host address equals the network address.",
        `Use ${n2ip(net + 1)} – ${n2ip(b - 1)}.`,
      );
    if (len < 31 && ip === b)
      add(
        "HOST_IS_BROADCAST",
        "Host address equals the broadcast address.",
        `Use ${n2ip(net + 1)} – ${n2ip(b - 1)}.`,
      );
    if (i.ip.startsWith("169.254."))
      add(
        "APIPA",
        "Address is link-local (APIPA) – DHCP probably failed.",
        "Check DHCP server/scope or assign statically.",
      );
    if (i.ip.startsWith("127."))
      add(
        "LOOPBACK",
        "Loopback address cannot be used on a LAN interface.",
        "Assign a routable address.",
      );
    if (i.gateway) {
      const g = ip2n(i.gateway);
      if ((g & m) >>> 0 !== net)
        add(
          "GATEWAY_OFF_SUBNET",
          `Gateway ${i.gateway} is outside ${n2ip(net)}/${len}.`,
          "Gateway must be on the host subnet (usually first or last usable).",
        );
      else if (g === ip)
        add("GATEWAY_IS_SELF", "Gateway equals host address.", "Use the router interface IP.");
      else if (g === net || g === b)
        add(
          "GATEWAY_INVALID_ADDRESS",
          "Gateway is network/broadcast address.",
          "Use a usable host address.",
        );
    } else
      add(
        "NO_GATEWAY",
        "No default gateway: host cannot reach other subnets.",
        "Set the router interface address.",
      );
    const dns = String(i.dns || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      dnsOk = [];
    for (const d of dns) {
      try {
        ip2n(d);
        dnsOk.push(d);
      } catch (e) {
        add(
          "DNS_INVALID",
          `DNS entry "${d}" is not a valid IPv4 address.`,
          "Correct the octets (0–255).",
        );
      }
    }
    if (!dns.length)
      add("NO_DNS", "No DNS server: names will not resolve.", "Add at least one resolver.");
    return {
      valid: issues.length === 0,
      network: `${n2ip(net)}/${len}`,
      broadcast: n2ip(b),
      usableRange: len >= 31 ? "n/a" : `${n2ip(net + 1)} – ${n2ip(b - 1)}`,
      dnsAccepted: dnsOk,
      issues,
    };
  },
});
