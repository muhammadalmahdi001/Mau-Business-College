// Batch 5: GDL-301 ICC colour engine.
import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
import * as I from "../core/lib/icc.mjs";
const rng = (s) => () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
test("GDL-301 CIEDE2000 reproduces the published Sharma/Wu/Dalal test pairs (including the hue-wrap and neutral cases)", () => {
  const T = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
    [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
    [[50, 2.5, 0], [50, 0, -2.5], 4.3065],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[50, 2.5, 0], [61, -5, 29], 22.8977],
    [[50, 2.5, 0], [56, -27, -3], 31.903],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ];
  for (const [a, b, e] of T)
    assert.ok(
      Math.abs(I.deltaE2000(a, b) - e) < 0.0006,
      `${a} vs ${b}: ${I.deltaE2000(a, b)} expected ${e}`,
    );
  assert.equal(I.deltaE2000([50, 10, 10], [50, 10, 10]), 0);
  assert.ok(
    Math.abs(I.deltaE2000([30, 5, 5], [60, -20, 40]) - I.deltaE2000([60, -20, 40], [30, 5, 5])) <
      1e-9,
  );
});
test("GDL-301 RGB profile: header/tags parsed, sRGB white is Lab(100,0,0), primaries match published D50 Lab values, round trip is lossless, out-of-gamut detected, Lab<->XYZ inverse", () => {
  const p = I.parseProfile(I.buildSrgbProfile()),
    mt = I.matrixTrc(p);
  assert.deepEqual([p.space, p.pcs, p.cls, p.version], ["RGB", "XYZ", "mntr", "2.2"]);
  assert.equal(p.description, "VTL synthetic sRGB (D50)");
  const lab = (rgb) => I.xyzToLab(I.rgbToXyz(mt, rgb));
  const w = lab([1, 1, 1]);
  assert.ok(Math.abs(w[0] - 100) < 0.05 && Math.abs(w[1]) < 0.05 && Math.abs(w[2]) < 0.1);
  const near = (a, b, t) => a.every((v, k) => Math.abs(v - b[k]) < t);
  assert.ok(near(lab([1, 0, 0]), [54.29, 80.8, 69.89], 0.3));
  assert.ok(near(lab([0, 1, 0]), [87.82, -79.27, 80.99], 0.4));
  assert.ok(near(lab([0, 0, 1]), [29.57, 68.29, -112.03], 0.5));
  assert.ok(near(lab([0, 0, 0]), [0, 0, 0], 0.01));
  const r = rng(3);
  for (let k = 0; k < 200; k++) {
    const c = [r(), r(), r()],
      back = I.xyzToRgb(mt, I.rgbToXyz(mt, c));
    assert.ok(back.inGamut);
    assert.ok(near(back.rgb, c, 0.002), `${c} -> ${back.rgb}`);
  }
  assert.equal(I.xyzToRgb(mt, I.labToXyz([60, 120, -100])).inGamut, false);
  for (let k = 0; k < 100; k++) {
    const L = [r() * 100, r() * 200 - 100, r() * 200 - 100],
      b = I.xyzToLab(I.labToXyz(L));
    assert.ok(near(b, L, 1e-6));
  }
});
test("GDL-301 printer profile: lut16 table parsed, CLUT interpolation matches the analytic press model off-grid, inversion finds CMYK that print the colour, gamut and ink limit respected", () => {
  const p = I.parseProfile(I.buildCmykProfile()),
    d = new I.Device(p);
  assert.deepEqual([p.space, p.pcs, p.cls], ["CMYK", "Lab", "prtr"]);
  assert.deepEqual(Object.keys(p.tags).sort(), ["A2B0", "A2B1", "desc", "wtpt"]);
  const r = rng(11);
  let worst = 0;
  for (let k = 0; k < 150; k++) {
    const v = [r(), r(), r(), r()];
    worst = Math.max(worst, I.deltaE2000(d.toLab(v), I.syntheticCmykLab(...v)));
  }
  assert.ok(worst < 1.0, `CLUT interpolation error ${worst}`); // 9-point grid: dark saturated regions interpolate worst, still under 1 dE2000 const paper = d.toLab([0, 0, 0, 0]); assert.ok(paper[0] > 95 && Math.abs(paper[1]) < 3); assert.ok(d.toLab([0, 0, 0, 1])[0] < 25);
  let maxE = 0;
  for (let k = 0; k < 24; k++) {
    const v = [r() * 0.9, r() * 0.9, r() * 0.9, r() * 0.5],
      lab = I.syntheticCmykLab(...v),
      inv = d.fromLab(lab, { maxInk: 4 });
    maxE = Math.max(maxE, inv.dE);
  }
  assert.ok(maxE < 1.0, `inversion worst dE ${maxE}`);
  const mt = I.matrixTrc(I.parseProfile(I.buildSrgbProfile())),
    blue = d.fromLab(I.xyzToLab(I.rgbToXyz(mt, [0, 0, 1])), { maxInk: 3 });
  assert.ok(blue.dE > 8, "saturated sRGB blue is outside this press gamut");
  const lim = d.fromLab(I.syntheticCmykLab(0.95, 0.9, 0.9, 0.95), { maxInk: 2.2 });
  assert.ok(lim.ink <= 2.2 + 0.05, `ink ${lim.ink}`);
  const bp = I.bpcXyz([0.4821, 0.5, 0.41245], [0, 0, 0], [0.02, 0.02, 0.02]);
  assert.ok(
    Math.abs(bp[1] - (0.5 * (1 - 0.02) + 0.02)) < 1e-9,
    "BPC is linear between source and destination black",
  );
  assert.deepEqual(I.bpcXyz([0, 0, 0], [0, 0, 0], [0.02, 0.03, 0.02]), [0.02, 0.03, 0.02]);
  const wht = I.bpcXyz(I.D50, [0, 0, 0], [0.02, 0.02, 0.02]);
  assert.ok(
    wht.every((v, k) => Math.abs(v - I.D50[k]) < 1e-9),
    "white is preserved by BPC",
  );
});
test("GDL-301 profile validation: bad magic, truncation, tag past the end, absurd tag table, v4 lutAToB reported clearly, wrong profile class", async () => {
  const good = I.buildCmykProfile(5);
  assert.throws(() => I.parseProfile(Buffer.alloc(50)), /too small/);
  assert.throws(() => I.parseProfile(Buffer.alloc(200)), /acsp/);
  assert.throws(() => I.parseProfile(good.subarray(0, 300)), /truncated/);
  const bad = Buffer.from(good);
  bad.writeUInt32BE(5000, 128);
  assert.throws(() => I.parseProfile(bad), /corrupt tag table/);
  const past = Buffer.from(good);
  past.writeUInt32BE(good.length + 100, 132 + 12 * 2 + 8);
  assert.throws(() => I.parseProfile(past), /runs past the end/);
  const v4 = Buffer.from(good),
    p0 = I.parseProfile(good);
  for (const t of ["A2B0", "A2B1"]) v4.write("mAB ", p0.tags[t].off, "latin1");
  assert.throws(() => new I.Device(I.parseProfile(v4)), /version-4 lutAToB/);
  const lutLess = I.parseProfile(I.buildSrgbProfile());
  assert.throws(() => new I.Device(lutLess), /no A2B/);
  await assert.rejects(
    () =>
      call("GDL-301", {
        action: "convert",
        printerProfile: I.buildSrgbProfile().toString("base64"),
      }),
    /printer profile must be CMYK/,
  );
  await assert.rejects(
    () =>
      call("GDL-301", {
        action: "convert",
        sourceProfile: I.buildCmykProfile(5).toString("base64"),
      }),
    /matrix\/TRC/,
  );
  await assert.rejects(
    () => call("GDL-301", { action: "convert", colors: [[300, 0, 0]] }),
    /0-255/,
  );
  await assert.rejects(() => call("GDL-301", { action: "convert", colors: ["#12345"] }), /#rrggbb/);
  await assert.rejects(() => call("GDL-301", { maxInkPercent: 50 }), /150-400/);
  await assert.rejects(() => call("GDL-301", { printerProfile: "AAAA" }), /at most 12 MB|132|ICC/);
});
test("GDL-301 service: demo self-check matches the published values; white prints as paper, black as heavy K; BPC changes darks; ink limit holds; a supplied profile gives identical results to the built-in", async () => {
  const d = await call("GDL-301");
  assert.ok(
    d.engineSelfCheck.ciede2000_published_pairs.every(
      (x) => Math.abs(x.computed - x.published) < 0.0006,
    ),
  );
  assert.ok(Math.abs(d.engineSelfCheck.sRGBwhiteLab[0] - 100) < 0.1);
  assert.equal(d.printer, "VTL synthetic CMYK press (teaching profile)");
  const by = (rgb) => d.colours.find((c) => c.rgb.join() === rgb.join());
  assert.deepEqual(by([255, 255, 255]).cmykPercent, [0, 0, 0, 0]);
  assert.ok(by([255, 255, 255]).deltaE2000 < 0.5);
  assert.ok(by([0, 0, 0]).cmykPercent[3] >= 50);
  assert.ok(by([0, 0, 0]).deltaE2000 < 2);
  assert.ok(d.colours.every((c) => c.totalInkPercent <= 301));
  assert.match(by([20, 40, 220]).verdict, /OUT OF GAMUT/);
  assert.ok(d.outOfGamut >= 1 && d.outOfGamut < d.colours.length);
  assert.match(by([128, 128, 128]).verdict, /matches|close/);
  assert.match(d.gamutCoverage.grid, /27 colours/);
  const pct = parseInt(d.gamutCoverage.reproducible);
  assert.ok(pct > 20 && pct < 100);
  const grey = by([128, 128, 128]);
  assert.ok(
    Math.abs(grey.softProofRgb[0] - 128) < 14 && Math.abs(grey.softProofRgb[2] - 128) < 14,
    `grey soft proof ${grey.softProofRgb}`,
  );
  const red = by([200, 30, 40]);
  assert.ok(
    red.cmykPercent[1] > 50 && red.cmykPercent[2] > 40 && red.cmykPercent[0] < 40,
    `red should be magenta+yellow: ${red.cmykPercent}`,
  );
  const tight = await call("GDL-301", {
    action: "convert",
    colors: [
      [0, 0, 0],
      [20, 20, 30],
    ],
    maxInkPercent: 200,
  });
  assert.ok(tight.colours.every((c) => c.totalInkPercent <= 205));
  const noBpc = await call("GDL-301", { action: "convert", colors: [[10, 10, 10]], bpc: "no" }),
    yesBpc = await call("GDL-301", { action: "convert", colors: [[10, 10, 10]], bpc: "yes" });
  assert.ok(yesBpc.blackPointCompensation && !noBpc.blackPointCompensation);
  assert.ok(yesBpc.colours[0].deltaE2000 <= noBpc.colours[0].deltaE2000 + 0.5);
  assert.notDeepEqual(yesBpc.colours[0].target, noBpc.colours[0].target);
  const explicit = await call("GDL-301", {
      action: "convert",
      sourceProfile: I.buildSrgbProfile().toString("base64"),
      printerProfile: I.buildCmykProfile().toString("base64"),
      colors: [[200, 30, 40]],
    }),
    dflt = await call("GDL-301", { action: "convert", colors: [[200, 30, 40]] });
  assert.deepEqual(explicit.colours[0].cmykPercent, dflt.colours[0].cmykPercent);
  const ins = await call("GDL-301", { action: "inspect" });
  assert.equal(ins.printer.colourSpace, "CMYK");
  assert.deepEqual(ins.printer.lutTags, ["A2B0:mft2", "A2B1:mft2"]);
  assert.equal(ins.source.hasMatrixTrc, true);
  const g = await call("GDL-301", { action: "gamut", gamutSteps: 3 });
  assert.ok(g.hardestColour.dE > 3);
  const hexRow = await call("GDL-301", { action: "convert", colors: ["#c81e28"] });
  assert.deepEqual(hexRow.colours[0].rgb, [200, 30, 40]);
});
