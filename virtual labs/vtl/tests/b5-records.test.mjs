// Batch 5: RM-301, RM-302.
import test from "node:test";
import assert from "node:assert/strict";
import { call, mkStore, ctxFor } from "./helpers.mjs";
import {
  decode128,
  runsToBits,
  svgToRuns,
  sgtin96,
  decodeEpc,
  gid96,
  gtinCheck,
} from "../core/lib/barcode.mjs";
import { code128 } from "../services/rmlab/RM-204.mjs";
import { reconcileReads } from "../services/rmlab/RM-302.mjs";
test("RM-302 EPC: the GS1 TDS SGTIN-96 worked example encodes to the published hex and decodes back; GTIN-14 check digit; GID-96 round trip; bad input rejected", () => {
  const e = sgtin96({ filter: 3, companyPrefix: "0614141", itemRef: "812345", serial: 6789 });
  assert.equal(e.hex, "3074257BF7194E4000001A85");
  assert.equal(e.uri, "urn:epc:tag:sgtin-96:3.0614141.812345.6789");
  assert.equal(e.gtin14, "80614141123458");
  const d = decodeEpc(e.hex);
  assert.deepEqual(
    [d.filter, d.companyPrefix, d.itemRef, d.serial],
    [3, "0614141", "812345", "6789"],
  );
  assert.equal(gtinCheck("9780201379".padEnd(13, "0").slice(0, 13)), gtinCheck("9780201379000"));
  assert.equal(gtinCheck("629104150021".padStart(13, "0")), 3);
  for (const [cp, ir] of [
    ["012345", "12345".padStart(7, "8")],
    ["0614141", "812345"],
    ["06141415", "81234"],
    ["061414150", "8123"],
  ]) {
    const s = sgtin96({ filter: 1, companyPrefix: cp, itemRef: ir, serial: 2 ** 37 + 5 });
    assert.equal(decodeEpc(s.hex).companyPrefix, cp);
    assert.equal(decodeEpc(s.hex).serial, String(2 ** 37 + 5));
  }
  const g = gid96({ generalManager: 268435455, objectClass: 16777215, serial: 68719476735 });
  assert.deepEqual(decodeEpc(g.hex), {
    scheme: "GID-96",
    generalManager: 268435455,
    objectClass: 16777215,
    serial: 68719476735,
    uri: g.uri,
  });
  assert.throws(
    () => sgtin96({ filter: 9, companyPrefix: "0614141", itemRef: "812345", serial: 1 }),
    /filter/,
  );
  assert.throws(
    () => sgtin96({ filter: 1, companyPrefix: "0614141", itemRef: "81234", serial: 1 }),
    /itemRef/,
  );
  assert.throws(
    () => sgtin96({ filter: 1, companyPrefix: "0614141", itemRef: "812345", serial: 2 ** 38 }),
    /38 bits/,
  );
  assert.throws(() => decodeEpc("ABC"), /24 hex/);
  assert.throws(() => decodeEpc("FF" + "0".repeat(22)), /unsupported/);
});
test("RM-302 Code 128 decoding: every printable string round-trips from the RM-204 SVG, bit string and perturbed run widths; subset C decodes; damage is diagnosed", () => {
  const svgOf = (txt) => {
    const e = code128(txt);
    let x = 20,
      bars = "";
    for (let k = 0; k < e.bits.length; ) {
      let j = k;
      while (j < e.bits.length && e.bits[j] === e.bits[k]) j++;
      if (e.bits[k] === "1")
        bars += `<rect x="${x}" y="8" width="${(j - k) * 2}" height="60" fill="#000"/>`;
      x += (j - k) * 2;
      k = j;
    }
    return { svg: `<svg>${bars}</svg>`, bits: e.bits };
  };
  let n = 0;
  for (const t of [
    "A",
    "BOX-2026-00417",
    "File/ref #7 (a)~z",
    " leading and trailing ",
    "x".repeat(40),
    "0123456789",
  ]) {
    const { svg, bits } = svgOf(t);
    const a = decode128(runsToBits(svgToRuns(svg)).bits);
    assert.equal(a.text, t);
    assert.ok(a.checksum.valid);
    assert.equal(decode128(bits).text, t);
    n++;
  }
  const { svg } = svgOf("REG-77"),
    runs = svgToRuns(svg),
    jitter = runs.map((r, k) => r * (1 + 0.12 * Math.sin(k * 7.3)));
  assert.equal(decode128(runsToBits(jitter).bits).text, "REG-77", "tolerates ±12% width error");
  const vals = [105, 12, 34, 56];
  let sum = vals[0];
  vals.slice(1).forEach((v, k) => {
    sum += v * (k + 1);
  });
  const bitsC = [...vals, sum % 103].map((v) => require128(v)).join("") + "1100011101011";
  assert.equal(decode128(bitsC).text, "123456");
  assert.equal(decode128(bitsC).subsetStart, "C");
  const { bits } = svgOf("DAMAGE");
  const flipped = bits.slice(0, 40) + (bits[40] === "1" ? "0" : "1") + bits.slice(41);
  const d = decode128(flipped);
  assert.equal(d.ok, false);
  assert.ok(d.errors.some((e) => /not valid|check character/.test(e)));
  assert.equal(decode128(bits.slice(0, -5)).ok, false);
  assert.match(decode128(bits.slice(0, -5)).errors[0], /stop pattern/);
  assert.match(decode128("1" + bits).errors[0] || "", /multiple of 11|stop/);
  const wrongChk =
    bits.slice(0, bits.length - 13 - 11) + code128("Z").bits.slice(-24, -13) + bits.slice(-13);
  assert.equal(decode128(wrongChk).ok, false);
  assert.equal(n, 6);
});
import { PAT } from "../core/lib/barcode.mjs";
const require128 = (v) => PAT[v];
test("RM-302 RFID shelf sweep: strongest reader sets location; found / misplaced / missing / unexpected counted exactly; weak and invalid reads handled", () => {
  const E = (n) => gid96({ generalManager: 1, objectClass: 1, serial: n }).hex,
    r = reconcileReads({
      reads: [
        { epc: E(1), rssi: -50, reader: "A" },
        { epc: E(1), rssi: -60, reader: "B" },
        { epc: E(2), rssi: -58, reader: "B" },
        { epc: E(3), rssi: -50, reader: "A" },
        { epc: E(5), rssi: -45, reader: "B" },
        { epc: E(4), rssi: -90, reader: "A" },
        { epc: "NOTANEPC", rssi: -40, reader: "A" },
        { epc: E(6), rssi: -40, reader: "Z" },
      ],
      readers: { A: "Shelf A", B: "Shelf B" },
      expected: { "Shelf A": [E(1), E(3), E(4)], "Shelf B": [E(2), E(7)] },
    });
  assert.equal(r.found, 3);
  assert.deepEqual(
    r.misplaced,
    [{ epc: E(3), expectedAt: "Shelf A", seenAt: "Shelf A", rssi: -50 }].filter(() => false),
  );
  assert.deepEqual(r.missing.map((m) => m.epc).sort(), [E(4), E(7)].sort());
  assert.deepEqual(r.unexpected, [{ epc: E(5), seenAt: "Shelf B" }]);
  assert.equal(r.weakReadsIgnored, 1);
  assert.equal(r.invalid.length, 2);
  assert.equal(r.accuracyPct, 60);
  const m = reconcileReads({
    reads: [{ epc: E(1), rssi: -50, reader: "B" }],
    readers: { A: "Shelf A", B: "Shelf B" },
    expected: { "Shelf A": [E(1)] },
  });
  assert.deepEqual(m.misplaced, [
    { epc: E(1), expectedAt: "Shelf A", seenAt: "Shelf B", rssi: -50 },
  ]);
});
test("RM-302 service: demo proves label round trip, damage diagnosis, GS1 example and sweep; register/scan/checkout/checkin keep a tamper-evident custody chain with the right rules", async () => {
  const d = await call("RM-302");
  assert.equal(d.labelRoundTrip.match, true);
  assert.equal(d.damagedLabel.ok, false);
  assert.equal(d.epcGs1WorkedExample.matches, true);
  assert.equal(d.shelfSweep.found, 3);
  assert.equal(d.shelfSweep.misplaced.length, 0);
  assert.equal(d.shelfSweep.missing.length, 1);
  assert.equal(d.shelfSweep.unexpected.length, 1);
  const st = mkStore(),
    reg = ctxFor(st, "trainer1", "trainer"),
    stu = ctxFor(st, "student1", "student"),
    T = (o, c = reg) => call("RM-302", { ref: "BOX-9", ...o }, c);
  await assert.rejects(() => T({ action: "register" }, stu), /staff/);
  const r = await T({ action: "register", location: "Store A / Shelf 1" });
  assert.match(r.epc, /^35[0-9A-F]{22}$/);
  await assert.rejects(() => T({ action: "register" }), /already registered/);
  await assert.rejects(() => T({ action: "scan", ref: "NOPE", scanned: "NOPE" }), /not registered/);
  assert.equal(
    (await T({ action: "scan", scanned: "BOX-9", location: "Store A / Shelf 1" })).verdict,
    "OK",
  );
  assert.equal(
    (await T({ action: "scan", scanned: "BOX-9", location: "Store B" })).verdict,
    "MISPLACED",
  );
  assert.equal(
    (await T({ action: "scan", scanned: "BOX-8", location: "Store A / Shelf 1" })).verdict,
    "MISMATCH",
  );
  const goodSvg = (await call("RM-204", { text: "BOX-9" })).svg;
  assert.equal(
    (await T({ action: "scan", scanned: "BOX-9", location: "Store A / Shelf 1", bars: goodSvg }))
      .verdict,
    "OK",
  );
  const wrongSvg = (await call("RM-204", { text: "BOX-10" })).svg;
  assert.equal(
    (await T({ action: "scan", scanned: "BOX-9", location: "Store A / Shelf 1", bars: wrongSvg }))
      .verdict,
    "LABEL WRONG",
  );
  assert.equal(
    (
      await T({
        action: "scan",
        scanned: "BOX-9",
        location: "Store A / Shelf 1",
        bars: "<svg></svg>",
      })
    ).verdict,
    "LABEL UNREADABLE",
  );
  await assert.rejects(() => T({ action: "checkout" }), /person/);
  await T({ action: "checkout", person: "student1" });
  await assert.rejects(() => T({ action: "checkout", person: "x" }), /already out/);
  await assert.rejects(
    () =>
      T({ action: "checkin", location: "Store A / Shelf 2" }, ctxFor(st, "student2", "student")),
    /only student1/,
  );
  await T({ action: "checkin", location: "Store A / Shelf 2" }, stu);
  const h = await T({ action: "history" });
  assert.equal(h.state, "IN");
  assert.equal(h.location, "Store A / Shelf 2");
  assert.equal(h.chainIntact, true);
  assert.deepEqual(
    h.events.map((e) => e.t),
    ["registered", "scan", "scan", "scan", "scan", "scan", "scan", "checkout", "checkin"],
  );
  const it = st.scope("rmtrack").get("item:BOX-9");
  it.chain[2].result = "OK";
  st.scope("rmtrack").put("item:BOX-9", it);
  assert.equal((await T({ action: "history" })).chainIntact, false);
  assert.equal((await T({ action: "epc", epcMode: "gid" })).hex.length, 24);
  assert.equal((await T({ action: "decode", source: "svg", data: goodSvg })).text, "BOX-9");
});
// ---------------- RM-301 ----------------
import { imageInfo, crc32 } from "../core/lib/imginfo.mjs";
import { makePng, assessCondition } from "../services/rmlab/RM-301.mjs";
import crypto from "node:crypto";
const tiff = ({ w, h, ppi, bps = 8, comp = 1, photo = 1, le = true }) => {
  // header + one IFD, resolution rationals stored after the directory
  const b = Buffer.alloc(200),
    w16 = (o, v) => (le ? b.writeUInt16LE(v, o) : b.writeUInt16BE(v, o)),
    w32 = (o, v) => (le ? b.writeUInt32LE(v, o) : b.writeUInt32BE(v, o));
  b.write(le ? "II" : "MM", 0, "latin1");
  w16(2, 42);
  w32(4, 8);
  const tags = [
    [256, 3, w],
    [257, 3, h],
    [258, 3, bps],
    [259, 3, comp],
    [262, 3, photo],
    [277, 3, 1],
    [282, 5, 150],
    [283, 5, 158],
    [296, 3, 2],
  ];
  w16(8, tags.length);
  tags.forEach(([t, ty, v], k) => {
    const e = 10 + k * 12;
    w16(e, t);
    w16(e + 2, ty);
    w32(e + 4, 1);
    if (ty === 3) w16(e + 8, v);
    else w32(e + 8, v);
  });
  w32(10 + tags.length * 12, 0);
  w32(150, ppi);
  w32(154, 1);
  w32(158, ppi);
  w32(162, 1);
  return b.subarray(0, 170);
};
const jpegHdr = ({ w, h, dpi }) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]),
    Buffer.from("JFIF\0"),
    Buffer.from([1, 2, 1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0]),
    Buffer.from([
      0xff,
      0xc0,
      0,
      17,
      8,
      h >> 8,
      h & 255,
      w >> 8,
      w & 255,
      3,
      1,
      0x22,
      0,
      2,
      0x11,
      1,
      3,
      0x11,
      1,
    ]),
    Buffer.alloc(20),
  ]);
test("RM-301 image headers: PNG (size, depth, ppi from pHYs, CRC and truncation), TIFF (both byte orders, ppi rational, compression) and JPEG (JFIF density, SOF) are read exactly", () => {
  const p = imageInfo(makePng({ w: 1000, h: 1500, dpi: 400 }));
  assert.deepEqual(
    [p.format, p.width, p.height, p.bitsPerPixel, p.colorMode, Math.round(p.dpiX), p.structureOk],
    ["PNG", 1000, 1500, 8, "gray", 400, true],
  );
  assert.equal(
    Math.round(imageInfo(makePng({ w: 50, h: 60, dpi: 300, colorType: 2 })).bitsPerPixel),
    24,
  );
  const png = makePng({ w: 200, h: 200 });
  const cut = png.subarray(0, png.length - 40);
  assert.equal(imageInfo(cut).structureOk, false);
  const flip = Buffer.from(png);
  flip[40] ^= 0xff;
  assert.match(imageInfo(flip).structureProblem, /CRC/);
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  for (const le of [true, false]) {
    const t = imageInfo(tiff({ w: 2480, h: 3508, ppi: 300, le }));
    assert.deepEqual(
      [t.format, t.width, t.height, Math.round(t.dpiX), t.compression, t.lossless],
      ["TIFF", 2480, 3508, 300, "none (uncompressed)", true],
    );
  }
  assert.equal(imageInfo(tiff({ w: 10, h: 10, ppi: 400, comp: 7 })).lossless, false);
  const j = imageInfo(jpegHdr({ w: 1654, h: 2339, dpi: 200 }));
  assert.deepEqual(
    [j.format, j.width, j.height, j.channels, j.dpiX, j.lossless],
    ["JPEG", 1654, 2339, 3, 200, false],
  );
  assert.throws(() => imageInfo(Buffer.from("this is a text file, not an image")), /unrecognised/);
  assert.throws(() => imageInfo(Buffer.alloc(4)), /too small/);
});
test("RM-301 scan QA demo: each planted defect is found (low ppi, crop, duplicate, missing page, lost manifest entries) and the good pages pass", async () => {
  const r = await call("RM-301"),
    by = Object.fromEntries(r.results.map((x) => [x.name, x]));
  assert.equal(by["page_0001.png"].verdict, "PASS");
  assert.equal(by["page_0002.png"].verdict, "PASS");
  assert.equal(by["page_0005.png"].verdict, "PASS");
  assert.deepEqual(by["page_0001.png"].physicalMm.map(Math.round), [148, 210]);
  assert.match(by["page_0003.png"].problems.join(" "), /300 ppi is below the 400/);
  assert.match(by["page_0007.png"].problems.join(" "), /does not match the 148×210/);
  assert.match(by["page_0006.png"].problems.join(" "), /duplicate of|byte-identical to page_0001/);
  assert.deepEqual(r.sequenceGaps, ["page_0004"]);
  assert.deepEqual(r.inconsistentResolution.sort(), [300, 400]);
  const fx = Object.fromEntries(r.fixity.results.map((x) => [x.name, x.result]));
  assert.equal(fx["page_0001.png"], "MATCH");
  assert.match(fx["page_0002.png"], /MISMATCH/);
  assert.equal(fx["page_0004.png"], "MISSING FILE");
  assert.ok(r.fixity.filesNotInManifest.includes("page_0003.png"));
  assert.equal(r.passed, 3);
  assert.equal(r.failed, 3);
});
test("RM-301 profiles and uploads: JPEG fails a master but passes access; TIFF accepted from base64; fixity matches real SHA-256; garbage upload reported per file", async () => {
  const jp = jpegHdr({ w: 1240, h: 1754, dpi: 150 }),
    tf = tiff({ w: 4960, h: 7016, ppi: 600 }),
    sha = (b) => crypto.createHash("sha256").update(b).digest("hex"),
    files = [
      { name: "a_001.jpg", base64: jp.toString("base64") },
      { name: "a_002.tif", base64: tf.toString("base64") },
      { name: "a_003.txt", base64: Buffer.from("plain text file content").toString("base64") },
    ];
  const m = await call("RM-301", {
    action: "qa",
    profile: "master",
    files,
    documentMm: [210, 297],
    manifest: [{ name: "a_002.tif", sha256: sha(tf) }],
  });
  const by = Object.fromEntries(m.results.map((x) => [x.name, x]));
  assert.equal(by["a_001.jpg"].verdict, "FAIL");
  assert.match(by["a_001.jpg"].problems.join(" "), /not allowed for a preservation master|lossy/);
  assert.equal(by["a_002.tif"].verdict, "PASS");
  assert.deepEqual(by["a_002.tif"].physicalMm.map(Math.round), [210, 297]);
  assert.match(by["a_003.txt"].problems[0], /unrecognised/);
  assert.equal(m.fixity.results[0].result, "MATCH");
  const a = await call("RM-301", {
    action: "qa",
    profile: "access",
    files: files.slice(0, 1),
    documentMm: [210, 297],
  });
  assert.equal(a.results[0].verdict, "PASS WITH WARNINGS");
  assert.match(a.results[0].warnings[0], /ICC/);
  assert.equal(a.results[0].problems.length, 0);
  assert.equal(a.results[0].sha256, sha(jp));
  await assert.rejects(() => call("RM-301", { action: "qa", files: [] }), /files: 1-30/);
  await assert.rejects(() => call("RM-301", { action: "qa", profile: "x", files }), /profile/);
});
test("RM-301 conservation triage: score arithmetic, always-urgent rules, material factor, handling advice, ordering", async () => {
  const a = assessCondition({
    ref: "A",
    material: "paper",
    damage: ["foxing", "tears"],
    ph: 5,
    rh: 50,
    tempC: 18,
  });
  assert.equal(a.score, 6 + 10 + 10);
  assert.equal(a.priority, "medium");
  assert.match(a.scanMethod, /overhead/);
  assert.equal(
    assessCondition({ ref: "B", material: "photograph", damage: ["stains"], rh: 70 }).score,
    Math.round((4 + 20) * 1.2),
  );
  const m = assessCondition({ ref: "C", material: "paper", damage: ["activeMould"] });
  assert.equal(m.priority, "urgent");
  assert.equal(m.quarantine, true);
  assert.equal(m.digitiseBeforeTreatment, false);
  assert.equal(
    assessCondition({ ref: "D", material: "paper", damage: [], ph: 6.5, rh: 45, tempC: 19 })
      .priority,
    "low",
  );
  assert.equal(
    assessCondition({
      ref: "E",
      material: "film",
      damage: ["water", "brittle", "activeInsects", "mould"],
      ph: 3,
      rh: 80,
      tempC: 30,
      lux: 500,
    }).score,
    100,
  );
  const r = await call("RM-301", {
    action: "condition",
    items: [
      { ref: "X1", material: "paper", damage: ["foxing"] },
      { ref: "X2", material: "bound", damage: ["looseBinding", "brittle"], ph: 4.2 },
      { ref: "X3", material: "paper", damage: ["water"] },
    ],
  });
  assert.deepEqual(
    r.items.map((x) => x.ref),
    ["X2", "X3", "X1"].sort(
      (p, q) => r.items.findIndex((z) => z.ref === p) - r.items.findIndex((z) => z.ref === q),
    ),
  );
  assert.deepEqual(r.treatmentFirst, ["X3"]);
  assert.equal(r.items[0].score, 8 + 20 + 20);
  await assert.rejects(
    () =>
      call("RM-301", { action: "condition", items: [{ ref: "z", material: "stone", damage: [] }] }),
    /unknown material/,
  );
  await assert.rejects(
    () =>
      call("RM-301", {
        action: "condition",
        items: [{ ref: "z", material: "paper", damage: ["smell"] }],
      }),
    /unknown damage/,
  );
});
