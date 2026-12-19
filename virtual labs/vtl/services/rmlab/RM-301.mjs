import zlib from "node:zlib";
import crypto from "node:crypto";
import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { imageInfo, crc32 } from "../../core/lib/imginfo.mjs";
const PROFILES = {
  master: { label: "preservation master", formats: ["TIFF", "PNG"], lossless: true, minPpi: 400 },
  ocr: {
    label: "OCR / working copy",
    formats: ["TIFF", "PNG", "JPEG"],
    lossless: false,
    minPpi: 300,
  },
  access: {
    label: "web access copy",
    formats: ["JPEG", "PNG", "TIFF"],
    lossless: false,
    minPpi: 150,
  },
};
export const makePng = ({ w, h, dpi = 400, depth = 8, colorType = 0, mark = 0 }) => {
  const ch = { 0: 1, 2: 3 }[colorType] || 1,
    chunk = (t, d) => {
      const b = Buffer.concat([Buffer.from(t), d]),
        o = Buffer.alloc(4 + b.length + 4);
      o.writeUInt32BE(d.length);
      b.copy(o, 4);
      o.writeUInt32BE(crc32(b), 4 + b.length);
      return o;
    },
    ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = depth;
  ihdr[9] = colorType;
  const ppm = Buffer.alloc(9);
  ppm.writeUInt32BE(Math.round(dpi / 0.0254), 0);
  ppm.writeUInt32BE(Math.round(dpi / 0.0254), 4);
  ppm[8] = 1;
  const raw = Buffer.alloc((Math.ceil((w * ch * depth) / 8) + 1) * h);
  raw[Math.min(raw.length - 1, 2)] = mark;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("pHYs", ppm),
    chunk("IDAT", zlib.deflateSync(raw, { level: 1 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};
const W = {
    activeMould: 30,
    activeInsects: 30,
    water: 25,
    brittle: 20,
    inkCorrosion: 15,
    mould: 12,
    tears: 10,
    looseBinding: 8,
    foxing: 6,
    stains: 4,
  },
  MAT = { photograph: 1.2, film: 1.2, parchment: 1.1, paper: 1, bound: 1 };
const ACT = {
  activeMould:
    "Isolate immediately (bag and quarantine), do not brush or vacuum; wear a P2/N95 mask and gloves; call a conservator before any treatment; dry the storage area",
  activeInsects:
    "Isolate and freeze-treat per conservator guidance; inspect neighbouring items and traps",
  water:
    "Interleave with blotting paper, air-dry flat away from heat, act within 48 h to prevent mould",
  brittle:
    "Support on a rigid board, no page turning by edge; use an overhead or cradle scanner only, never an auto-feeder or flatbed press",
  inkCorrosion: "Do not mend with adhesive tape; digitise first, then refer to a conservator",
  mould: "Dry-clean only after the mould is confirmed inactive; store in a dry, ventilated place",
  tears:
    "Never use adhesive tape; support with polyester sleeves, digitise with the page unfolded and supported",
  looseBinding: "Tie with cotton tape; use a V-cradle (max ~120° opening) when scanning",
  foxing: "Monitor; control humidity below 55%",
  stains: "Document with photographs; no wet cleaning without a conservator",
};
export function assessCondition(it) {
  const dm = new Set(it.damage || []);
  for (const d of dm)
    need(W[d] !== undefined, `unknown damage "${d}" (${Object.keys(W).join(", ")})`);
  need(
    MAT[it.material] !== undefined,
    `unknown material "${it.material}" (${Object.keys(MAT).join(", ")})`,
  );
  let s = 0;
  const why = [];
  for (const d of dm) {
    s += W[d];
    why.push(`${d} +${W[d]}`);
  }
  if (it.ph != null) {
    need(it.ph >= 1 && it.ph <= 14, "pH 1-14");
    if (it.ph < 4.5) {
      s += 20;
      why.push("pH<4.5 severe acidity +20");
    } else if (it.ph < 5.5) {
      s += 10;
      why.push("pH<5.5 acidic +10");
    }
  }
  if (it.rh != null) {
    if (it.rh > 65) {
      s += 20;
      why.push("RH>65% mould risk +20");
    } else if (it.rh > 55) {
      s += 10;
      why.push("RH>55% +10");
    } else if (it.rh < 30) {
      s += 8;
      why.push("RH<30% embrittlement +8");
    }
  }
  if (it.tempC != null) {
    if (it.tempC > 25) {
      s += 10;
      why.push("temperature>25°C +10");
    } else if (it.tempC > 20) {
      s += 5;
      why.push("temperature>20°C +5");
    }
  }
  if (it.lux != null && it.lux > 200) {
    s += it.material === "photograph" || it.material === "film" ? 10 : 4;
    why.push("light>200 lux");
  }
  s = Math.min(100, round(s * MAT[it.material], 0));
  const urgent = dm.has("activeMould") || dm.has("activeInsects") || dm.has("water"),
    priority = urgent || s >= 60 ? "urgent" : s >= 40 ? "high" : s >= 20 ? "medium" : "low",
    actions = [...dm].sort((a, b) => W[b] - W[a]).map((d) => ACT[d]),
    fragile =
      dm.has("brittle") ||
      dm.has("tears") ||
      dm.has("looseBinding") ||
      dm.has("inkCorrosion") ||
      it.material === "bound";
  if (it.rh > 55 || it.tempC > 25)
    actions.push(
      "Improve storage: target 15-20 °C and 30-50 % RH, stable (avoid daily swings), away from external walls and water pipes",
    );
  return {
    ref: it.ref,
    material: it.material,
    score: s,
    priority,
    quarantine: dm.has("activeMould") || dm.has("activeInsects"),
    scanMethod: fragile
      ? "overhead / cradle scanner, hands-free support, no feeder"
      : "flatbed or overhead acceptable",
    digitiseBeforeTreatment: !(dm.has("activeMould") || dm.has("water")),
    actions,
    scoreBreakdown: why,
  };
}
export default svc({
  id: "RM-301",
  lab: "RMLAB",
  title: "Archive digitisation: scan quality assurance, fixity manifests and conservation triage",
  summary:
    "Two halves of turning paper records into a trustworthy digital archive. Scan QA reads the real file bytes of PNG, JPEG and TIFF images (dimensions, bit depth, colour mode, compression, resolution metadata, PNG chunk CRCs and truncation), checks them against a preservation-master, OCR or access profile, derives the physical page size from pixels and ppi and compares it with the document (catching crops and wrong resolution), finds sequence gaps and duplicate pages, computes SHA-256 fixity and verifies a manifest. Conservation triage scores each item's damage, acidity and storage conditions into urgent/high/medium/low with handling, scanning-method and treatment-referral guidance.",
  stateful: false,
  untested:
    "no document scanner, physical records or conservator were available: the QA is verified on image files generated for the tests (and header-only JPEG/TIFF fixtures), not on real scanner output; the condition weights are a transparent teaching rubric, not a conservator's judgement or a standards-body scoring method.",
  fields: [
    f("action", "text", "demo", "demo | qa | condition", ["demo", "qa", "condition"]),
    f("profile", "text", "master", "master | ocr | access", ["master", "ocr", "access"]),
    f("documentMm", "json", [148, 210], "physical page size mm (width, height) or [] to skip"),
    f("files", "json", [], "qa: [{name, base64}] (PNG/JPEG/TIFF, up to 30 files, 8 MB each)"),
    f("manifest", "json", [], "qa: [{name, sha256}] expected checksums"),
    f("items", "json", [], "condition: [{ref, material, damage[], ph, rh, tempC, lux}]"),
  ],
  run(i) {
    if (i.action === "condition" || (i.action === "demo" && false)) {
      need(Array.isArray(i.items) && i.items.length >= 1 && i.items.length <= 500, "items: 1-500");
      const r = i.items.map(assessCondition).sort((a, b) => b.score - a.score);
      return {
        assessed: r.length,
        byPriority: r.reduce((m, x) => ({ ...m, [x.priority]: (m[x.priority] || 0) + 1 }), {}),
        treatmentFirst: r.filter((x) => x.priority === "urgent").map((x) => x.ref),
        items: r,
        rubric:
          "Weights: " +
          Object.entries(W)
            .map(([k, v]) => `${k} ${v}`)
            .join(", ") +
          "; pH, humidity, temperature and light add points; photographs/film ×1.2, parchment ×1.1; active mould, insects or water are always urgent. A conservator makes the real decision.",
      };
    }
    const P = PROFILES[i.profile];
    need(P, "profile must be master, ocr or access");
    let files = i.files;
    const generated = i.action === "demo";
    if (generated) {
      const mk = (n, o) => ({ name: n, buf: makePng(o) }),
        base = mk("page_0001.png", { w: 2331, h: 3307, dpi: 400 });
      files = [
        base,
        mk("page_0002.png", { w: 2331, h: 3307, dpi: 400, mark: 2 }),
        mk("page_0003.png", { w: 1748, h: 2480, dpi: 300 }),
        mk("page_0005.png", { w: 2331, h: 3307, dpi: 400, mark: 5 }),
        { name: "page_0006.png", buf: base.buf },
        mk("page_0007.png", { w: 1800, h: 3307, dpi: 400 }),
      ];
      i = {
        ...i,
        manifest: [
          {
            name: "page_0001.png",
            sha256: crypto.createHash("sha256").update(base.buf).digest("hex"),
          },
          { name: "page_0002.png", sha256: "0".repeat(64) },
          { name: "page_0004.png", sha256: "1".repeat(64) },
        ],
      };
    }
    need(Array.isArray(files) && files.length >= 1 && files.length <= 30, "files: 1-30");
    const rows = [],
      seen = new Map();
    for (const fl of files) {
      const buf = fl.buf || Buffer.from(String(fl.base64 || ""), "base64");
      need(/^[\w.-]{1,80}$/.test(fl.name || ""), `bad file name "${fl.name}"`);
      need(buf.length > 0 && buf.length <= 8e6, `${fl.name}: empty or over 8 MB`);
      const sha = crypto.createHash("sha256").update(buf).digest("hex");
      let info,
        fail = [],
        warn = [];
      try {
        info = imageInfo(buf);
      } catch (e) {
        rows.push({
          name: fl.name,
          sha256: sha,
          bytes: buf.length,
          verdict: "FAIL",
          problems: [e.message],
        });
        continue;
      }
      if (!P.formats.includes(info.format))
        fail.push(`${info.format} is not allowed for a ${P.label} (use ${P.formats.join("/")})`);
      if (P.lossless && !info.lossless)
        fail.push(
          `${info.compression} compression is lossy: a preservation master must be lossless`,
        );
      if (!info.structureOk) fail.push(info.structureProblem);
      const dpi = info.dpiX;
      if (!dpi) fail.push("no resolution metadata: the physical size and ppi cannot be proven");
      else {
        if (dpi < P.minPpi - 0.5)
          fail.push(`${round(dpi, 0)} ppi is below the ${P.minPpi} ppi minimum for a ${P.label}`);
        if (info.dpiY && Math.abs(info.dpiX - info.dpiY) / info.dpiX > 0.02)
          fail.push(
            `horizontal ${round(info.dpiX, 0)} and vertical ${round(info.dpiY, 0)} ppi differ: the image is stretched`,
          );
      }
      if (info.bitsPerPixel < 8 || (info.colorMode === "rgb" && info.bitsPerChannel < 8))
        fail.push(
          `${info.bitsPerPixel} bits per pixel is too shallow (8-bit grey or 24-bit colour minimum)`,
        );
      if (info.colorMode === "cmyk") warn.push("CMYK: convert to RGB or grey for preservation");
      if (info.colorMode !== "gray" && !info.iccProfileEmbedded)
        warn.push("colour image without an embedded ICC profile");
      let mm = null;
      if (dpi) {
        mm = [
          round((info.width / info.dpiX) * 25.4, 1),
          round((info.height / (info.dpiY || info.dpiX)) * 25.4, 1),
        ];
        if (i.documentMm?.length === 2) {
          const [a, b] = i.documentMm,
            fit = (x, y) => Math.abs(x - a) / a <= 0.03 && Math.abs(y - b) / b <= 0.03;
          if (!fit(mm[0], mm[1]) && !fit(mm[1], mm[0]))
            fail.push(
              `scanned area ${mm[0]}×${mm[1]} mm does not match the ${a}×${b} mm document (cropped, wrong ppi or partial page)`,
            );
        }
      }
      const dupOf = seen.get(sha);
      if (dupOf) fail.push(`byte-identical to ${dupOf}: duplicate page`);
      else seen.set(sha, fl.name);
      rows.push({
        name: fl.name,
        format: info.format,
        widthPx: info.width,
        heightPx: info.height,
        ppi: dpi ? round(dpi, 0) : null,
        bitsPerPixel: info.bitsPerPixel,
        colorMode: info.colorMode,
        compression: info.compression,
        physicalMm: mm,
        bytes: buf.length,
        sha256: sha,
        verdict: fail.length ? "FAIL" : warn.length ? "PASS WITH WARNINGS" : "PASS",
        problems: fail,
        warnings: warn,
      });
    }
    const seq = rows.map((r) => /^(.*?)(\d{3,6})\.\w+$/.exec(r.name)).filter(Boolean),
      gaps = [];
    if (seq.length === rows.length && new Set(seq.map((m) => m[1])).size === 1) {
      const nums = seq.map((m) => +m[2]).sort((a, b) => a - b);
      for (let k = 1; k < nums.length; k++)
        for (let n = nums[k - 1] + 1; n < nums[k]; n++)
          gaps.push(seq[0][1] + String(n).padStart(seq[0][2].length, "0"));
      if (nums[0] !== 1) gaps.unshift(`(sequence starts at ${nums[0]}, not 1)`);
    }
    const byName = Object.fromEntries(rows.map((r) => [r.name, r])),
      fix = (i.manifest || []).map((m) => ({
        name: m.name,
        result: !byName[m.name]
          ? "MISSING FILE"
          : byName[m.name].sha256 === String(m.sha256).toLowerCase()
            ? "MATCH"
            : "CHECKSUM MISMATCH (file changed or corrupt)",
      })),
      extra = rows
        .filter(
          (r) => (i.manifest || []).length && !(i.manifest || []).some((m) => m.name === r.name),
        )
        .map((r) => r.name),
      ppis = [...new Set(rows.map((r) => r.ppi).filter(Boolean))];
    return {
      profile: P.label,
      standardNote:
        "VTL profiles are loosely modelled on common preservation guidance for text records (e.g. FADGI 3-star: 400 ppi lossless masters); they are a teaching rubric, not a certification.",
      files: rows.length,
      passed: rows.filter((r) => r.verdict !== "FAIL").length,
      failed: rows.filter((r) => r.verdict === "FAIL").length,
      sequenceGaps: gaps,
      inconsistentResolution: ppis.length > 1 ? ppis : null,
      fixity: { checked: fix.length, results: fix, filesNotInManifest: extra },
      results: rows,
      generatedForDemo: generated,
    };
  },
});
