import { svc, f } from "../../core/define.mjs";
import { need, forbid, sha, round } from "../../core/util.mjs";
import { code128 } from "./RM-204.mjs";
import {
  decode128,
  runsToBits,
  svgToRuns,
  sgtin96,
  gid96,
  decodeEpc,
} from "../../core/lib/barcode.mjs";
const lb = (code, W = 2) => {
  const e = code128(code);
  let x = 20,
    bars = "";
  for (let k = 0; k < e.bits.length; ) {
    let j = k;
    while (j < e.bits.length && e.bits[j] === e.bits[k]) j++;
    if (e.bits[k] === "1")
      bars += `<rect x="${x}" y="8" width="${(j - k) * W}" height="60" fill="#000"/>`;
    x += (j - k) * W;
    k = j;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x + 20} 80">${bars}</svg>`;
};
export function decodeSource(kind, data) {
  const bits =
    kind === "bits"
      ? String(data).trim()
      : runsToBits(
          kind === "svg"
            ? svgToRuns(data)
            : Array.isArray(data)
              ? data
              : String(data)
                  .split(/[\s,]+/)
                  .map(Number),
        ).bits;
  return { bits, ...decode128(bits) };
}
export function reconcileReads({ reads, readers, expected, minRssi = -70 }) {
  const per = {},
    weak = [],
    invalid = [];
  for (const r of reads) {
    let ok = true;
    try {
      decodeEpc(r.epc);
    } catch (e) {
      invalid.push({ epc: r.epc, why: e.message });
      ok = false;
    }
    if (!ok) continue;
    if (r.rssi < minRssi) {
      weak.push(r.epc);
      continue;
    }
    if (!readers[r.reader]) {
      invalid.push({ epc: r.epc, why: `unknown reader ${r.reader}` });
      continue;
    }
    ((per[r.epc] ||= {})[r.reader] ||= []).push(r.rssi);
  }
  const seen = {};
  for (const [epc, by] of Object.entries(per)) {
    const best = Object.entries(by)
      .map(([rd, v]) => ({ rd, mean: v.reduce((a, b) => a + b, 0) / v.length, n: v.length }))
      .sort((a, b) => b.mean - a.mean)[0];
    seen[epc] = {
      location: readers[best.rd],
      reader: best.rd,
      meanRssi: round(best.mean, 1),
      reads: best.n,
    };
  }
  const want = {};
  for (const [loc, list] of Object.entries(expected)) for (const e of list) want[e] = loc;
  const found = [],
    misplaced = [],
    missing = [],
    unexpected = [];
  for (const [e, loc] of Object.entries(want)) {
    if (!seen[e]) missing.push({ epc: e, expectedAt: loc });
    else if (seen[e].location === loc) found.push(e);
    else
      misplaced.push({ epc: e, expectedAt: loc, seenAt: seen[e].location, rssi: seen[e].meanRssi });
  }
  for (const e of Object.keys(seen))
    if (!want[e]) unexpected.push({ epc: e, seenAt: seen[e].location });
  return {
    expectedItems: Object.keys(want).length,
    found: found.length,
    misplaced,
    missing,
    unexpected,
    weakReadsIgnored: [...new Set(weak)].length,
    invalid,
    accuracyPct: Object.keys(want).length
      ? round((found.length / Object.keys(want).length) * 100, 1)
      : null,
  };
}
const chain = (item, ev) => {
  const prev = item.chain.at(-1)?.hash || "GENESIS",
    e = { ...ev, seq: item.chain.length + 1, prev };
  e.hash = sha(prev + JSON.stringify(ev));
  item.chain.push(e);
};
const intact = (item) => {
  let prev = "GENESIS";
  for (const e of item.chain) {
    const { hash, prev: p, seq, ...ev } = e;
    if (p !== prev || hash !== sha(prev + JSON.stringify(ev))) return false;
    prev = hash;
  }
  return true;
};
export default svc({
  id: "RM-302",
  lab: "RMLAB",
  title: "Scanner-verified barcode and RFID tracking of files and boxes",
  summary:
    "Closes the loop around the Code 128 labels from RM-204: decodes a label back from its bars (SVG, run-lengths or module bits) with start/stop/modulo-103 verification and damage diagnosis, encodes and decodes GS1 EPC tags (SGTIN-96 with the TDS partition table and GTIN-14 check digit, and GID-96 for in-house tags), reconciles RFID reader sweeps against the expected shelf inventory (found, misplaced, missing, unexpected, weak reads ignored, strongest-reader location), and keeps a hash-chained chain-of-custody per item for scanner events (register, scan with label verification, check-out, check-in).",
  stateful: true,
  untested:
    "no barcode scanner, RFID reader, tags or printed labels were available: bars are decoded from generated SVG/run-lengths and EPC encodings are checked against the GS1 TDS worked example, but real print quality, scanner behaviour and real tag read data were not tried.",
  fields: [
    f(
      "action",
      "text",
      "demo",
      "demo | decode | epc | reads | register | scan | checkout | checkin | history",
      ["demo", "decode", "epc", "reads", "register", "scan", "checkout", "checkin", "history"],
    ),
    f("source", "text", "svg", "decode: svg | runs | bits", ["svg", "runs", "bits"]),
    f("data", "area", "", "decode: the SVG, run widths or bit string"),
    f("epcMode", "text", "decode", "epc: decode | sgtin | gid", ["decode", "sgtin", "gid"]),
    f("epc", "text", "3074257BF7194E4000001A85"),
    f("sgtin", "json", { filter: 3, companyPrefix: "0614141", itemRef: "812345", serial: 6789 }),
    f("gid", "json", { generalManager: 95100000, objectClass: 5, serial: 1042 }),
    f("reads", "json", []),
    f("readers", "json", { R1: "Store A / Shelf 1", R2: "Store A / Shelf 2" }),
    f("expected", "json", {}),
    f("minRssi", "number", -70),
    f("ref", "text", "BOX-2026-00417"),
    f("location", "text", "Store A / Shelf 1"),
    f("scanned", "text", "", "scan: text the scanner returned"),
    f("bars", "area", "", "scan: optional SVG of the label to verify the print"),
    f("person", "text", ""),
  ],
  run(i, ctx) {
    const S = ctx.store.scope("rmtrack"),
      k = (r) => `item:${r}`;
    if (i.action === "decode") {
      need(i.data, "give the data to decode");
      const d = decodeSource(i.source, i.data);
      return {
        ok: d.ok,
        text: d.text,
        subset: d.subsetStart,
        checksum: d.checksum,
        errors: d.errors,
        modules: d.bits.length,
        symbols: d.symbols,
      };
    }
    if (i.action === "epc") {
      if (i.epcMode === "sgtin") return sgtin96(i.sgtin);
      if (i.epcMode === "gid") return gid96(i.gid);
      return decodeEpc(i.epc);
    }
    if (i.action === "reads") {
      need(Array.isArray(i.reads) && i.reads.length <= 20000, "reads: up to 20,000 tag reads");
      return reconcileReads(i);
    }
    if (i.action === "demo") {
      const code = "BOX-2026-00417",
        svg = lb(code),
        d = decodeSource("svg", svg),
        bad = svg.replace(/(<rect x="\d+" y="8" width=")(\d+)/, (m, a, w) => a + (+w + 2)),
        dd = (() => {
          try {
            return decodeSource("svg", bad);
          } catch (e) {
            return { ok: false, errors: [e.message] };
          }
        })();
      const std = sgtin96({ filter: 3, companyPrefix: "0614141", itemRef: "812345", serial: 6789 }),
        g = gid96({ generalManager: 95100000, objectClass: 5, serial: 1042 }),
        e1 = gid96({ generalManager: 95100000, objectClass: 5, serial: 1 }).hex,
        e2 = gid96({ generalManager: 95100000, objectClass: 5, serial: 2 }).hex,
        e3 = gid96({ generalManager: 95100000, objectClass: 5, serial: 3 }).hex,
        e4 = gid96({ generalManager: 95100000, objectClass: 5, serial: 4 }).hex,
        e9 = gid96({ generalManager: 95100000, objectClass: 5, serial: 99 }).hex;
      const rec = reconcileReads({
        reads: [
          { epc: e1, rssi: -52, reader: "R1" },
          { epc: e1, rssi: -66, reader: "R2" },
          { epc: e2, rssi: -49, reader: "R1" },
          { epc: e3, rssi: -55, reader: "R2" },
          { epc: e9, rssi: -58, reader: "R2" },
          { epc: e4, rssi: -81, reader: "R1" },
        ],
        readers: { R1: "Shelf 1", R2: "Shelf 2" },
        expected: { "Shelf 1": [e1, e2], "Shelf 2": [e3, e4] },
      });
      return {
        labelRoundTrip: {
          printed: code,
          decoded: d.text,
          match: d.text === code,
          checksum: d.checksum,
          modules: d.bits.length,
        },
        damagedLabel: { ok: dd.ok, diagnosis: dd.errors },
        epcGs1WorkedExample: {
          ...std,
          expectedHexFromGS1TDS: "3074257BF7194E4000001A85",
          matches: std.hex === "3074257BF7194E4000001A85",
          decoded: decodeEpc(std.hex),
        },
        inHouseTag: { ...g, decoded: decodeEpc(g.hex) },
        shelfSweep: rec,
      };
    }
    need(/^[\w.-]{1,40}$/.test(i.ref), "ref: 1-40 letters, digits, . _ -");
    const staff = ["trainer", "admin"].includes(ctx.user.role),
      now = ctx.now().toISOString(),
      who = i.person || ctx.user.id;
    if (i.action === "register") {
      forbid(staff, "Registry staff (trainer/admin) only");
      forbid(!S.get(k(i.ref)), `${i.ref} is already registered`);
      const n = S.keys("item:").length + 1,
        epc = gid96({ generalManager: 95100000, objectClass: 7, serial: n });
      const it = {
        ref: i.ref,
        location: i.location,
        state: "IN",
        custodian: null,
        epc: epc.hex,
        chain: [],
      };
      chain(it, { t: "registered", at: now, by: ctx.user.id, location: i.location });
      S.put(k(i.ref), it);
      return {
        ref: i.ref,
        epc: epc.hex,
        uri: epc.uri,
        label: "print with RM-204",
        location: i.location,
      };
    }
    const it = S.get(k(i.ref));
    need(it, `${i.ref} is not registered`, undefined);
    if (i.action === "history")
      return {
        ref: it.ref,
        state: it.state,
        location: it.location,
        custodian: it.custodian,
        chainIntact: intact(it),
        events: it.chain.map((e) => ({
          seq: e.seq,
          t: e.t,
          at: e.at,
          by: e.by,
          note: e.note || e.location || null,
        })),
      };
    if (i.action === "scan") {
      const out = { ref: i.ref, verdict: "OK", problems: [] };
      need(i.scanned, "scanned text required");
      if (i.scanned !== i.ref) {
        out.verdict = "MISMATCH";
        out.problems.push(`scanner read "${i.scanned}" but the item is ${i.ref}`);
      }
      if (i.bars) {
        let d;
        try {
          d = decodeSource("svg", i.bars);
        } catch (e) {
          d = { ok: false, errors: [e.message] };
        }
        out.label = { decodable: d.ok, text: d.text, errors: d.errors };
        if (!d.ok) {
          out.verdict = "LABEL UNREADABLE";
          out.problems.push(...d.errors);
        } else if (d.text !== i.ref) {
          out.verdict = "LABEL WRONG";
          out.problems.push(`label bars decode to "${d.text}", not ${i.ref}`);
        }
      }
      if (out.verdict === "OK" && i.location !== it.location) {
        out.verdict = "MISPLACED";
        out.problems.push(`registered at "${it.location}" but scanned at "${i.location}"`);
      }
      chain(it, {
        t: "scan",
        at: now,
        by: who,
        result: out.verdict,
        at_location: i.location,
        note: out.problems[0] || null,
      });
      S.put(k(i.ref), it);
      return { ...out, state: it.state };
    }
    if (i.action === "checkout") {
      need(it.state === "IN", `${i.ref} is already out with ${it.custodian}`);
      need(i.person, "person (who is taking it) is required");
      it.state = "OUT";
      it.custodian = i.person;
      chain(it, { t: "checkout", at: now, by: ctx.user.id, to: i.person });
      S.put(k(i.ref), it);
      ctx.audit("custody.checkout", i.ref, { to: i.person });
      return { ref: i.ref, state: "OUT", custodian: i.person };
    }
    if (i.action === "checkin") {
      need(it.state === "OUT", `${i.ref} is not checked out`);
      forbid(
        staff || it.custodian === ctx.user.id,
        `only ${it.custodian} or registry staff can check it back in`,
      );
      it.state = "IN";
      it.custodian = null;
      it.location = i.location;
      chain(it, { t: "checkin", at: now, by: ctx.user.id, location: i.location });
      S.put(k(i.ref), it);
      return { ref: i.ref, state: "IN", location: i.location };
    }
    need(false, "unknown action");
  },
});
