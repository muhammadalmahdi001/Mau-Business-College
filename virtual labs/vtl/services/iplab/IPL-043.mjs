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
  id: "IPL-043",
  lab: "IPLAB",
  title: "Network bill of materials & compatibility check",
  summary:
    "Costs a BOM (tiered discount, tax) and checks technical compatibility: PoE budget vs APs/phones, port count vs drops, uplink optics.",
  fields: [
    f("items", "json", [
      {
        sku: "SW-48P-POE",
        desc: "48-port PoE+ switch",
        qty: 2,
        price: 820,
        ports: 48,
        poeWatts: 370,
        uplink: "SFP+",
      },
      { sku: "AP-WIFI6", desc: "Wi-Fi 6 AP", qty: 12, price: 140, poeDraw: 25 },
      { sku: "SFP-10G-SR", desc: "10G SR optic", qty: 2, price: 45, optic: "SFP+" },
      { sku: "CAT6-305", desc: "Cat6 box 305m", qty: 4, price: 110 },
    ]),
    f("drops", "number", 70),
    f("taxPct", "number", 16),
    f("discountTiers", "json", [
      { over: 5000, pct: 3 },
      { over: 10000, pct: 6 },
    ]),
  ],
  run(i) {
    const lines = i.items.map((x) => {
        need(x.qty > 0 && x.price >= 0, `${x.sku}: qty>0 and price>=0`);
        return { ...x, line: round(x.qty * x.price, 2) };
      }),
      gross = sum(lines.map((l) => l.line)),
      tier = [...i.discountTiers].sort((a, b) => b.over - a.over).find((t) => gross > t.over),
      disc = tier ? (gross * tier.pct) / 100 : 0,
      net = gross - disc,
      tax = (net * i.taxPct) / 100;
    const sw = i.items.filter((x) => x.ports),
      ports = sum(sw.map((x) => x.ports * x.qty)),
      poeBudget = sum(sw.map((x) => (x.poeWatts || 0) * x.qty)),
      poeNeed = sum(i.items.filter((x) => x.poeDraw).map((x) => x.poeDraw * x.qty)),
      uplinksNeeded = sum(sw.filter((x) => x.uplink).map((x) => x.qty)),
      optics = sum(i.items.filter((x) => x.optic).map((x) => x.qty)),
      checks = [];
    checks.push({
      check: "Port capacity",
      pass: ports - uplinksNeeded * 0 >= i.drops,
      detail: `${ports} switch ports for ${i.drops} drops`,
    });
    checks.push({
      check: "PoE budget",
      pass: poeBudget >= poeNeed,
      detail: `${poeNeed} W required vs ${poeBudget} W available`,
    });
    checks.push({
      check: "Uplink optics",
      pass: optics >= uplinksNeeded,
      detail: `${optics} optics for ${uplinksNeeded} uplink-capable switches`,
    });
    return {
      lines,
      gross: round(gross),
      discount: round(disc),
      net: round(net),
      tax: round(tax),
      total: round(net + tax),
      compatibility: checks,
      compatible: checks.every((c) => c.pass),
    };
  },
});
