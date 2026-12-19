// Read image facts straight from file bytes (no decoding): PNG, JPEG (JFIF) and TIFF headers. Used for scan quality assurance.
import { VErr } from "../util.mjs";
const T = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = T[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const PNG_MODES = {
  0: ["gray", 1],
  2: ["rgb", 3],
  3: ["palette", 1],
  4: ["gray+alpha", 2],
  6: ["rgb+alpha", 4],
};
function png(b) {
  let o = 8,
    ihdr = null,
    dpi = null,
    icc = false,
    idat = 0,
    ended = false,
    bad = null;
  while (o + 12 <= b.length) {
    const len = b.readUInt32BE(o),
      type = b.toString("latin1", o + 4, o + 8);
    if (o + 12 + len > b.length) {
      bad = `chunk ${type} runs past the end of the file (truncated)`;
      break;
    }
    const data = b.subarray(o + 8, o + 8 + len),
      crc = b.readUInt32BE(o + 8 + len);
    if (crc32(b.subarray(o + 4, o + 8 + len)) !== crc) {
      bad = `CRC error in chunk ${type}`;
      break;
    }
    if (type === "IHDR")
      ihdr = {
        w: data.readUInt32BE(0),
        h: data.readUInt32BE(4),
        depth: data[8],
        ct: data[9],
        interlace: data[12],
      };
    else if (type === "pHYs" && data[8] === 1)
      dpi = [data.readUInt32BE(0) * 0.0254, data.readUInt32BE(4) * 0.0254];
    else if (type === "iCCP") icc = true;
    else if (type === "IDAT") idat += len;
    else if (type === "IEND") {
      ended = true;
      break;
    }
    o += 12 + len;
  }
  if (!ihdr) throw new VErr("PNG has no IHDR chunk");
  const [mode, ch] = PNG_MODES[ihdr.ct] || ["unknown", 1];
  return {
    format: "PNG",
    width: ihdr.w,
    height: ihdr.h,
    bitsPerChannel: ihdr.depth,
    channels: ch,
    colorMode: mode,
    bitsPerPixel: ihdr.depth * ch,
    dpiX: dpi?.[0] ?? null,
    dpiY: dpi?.[1] ?? null,
    compression: "deflate (lossless)",
    lossless: true,
    iccProfileEmbedded: icc,
    structureOk: !bad && ended && idat > 0,
    structureProblem:
      bad || (!ended ? "no IEND chunk: file is truncated" : idat === 0 ? "no image data" : null),
  };
}
function jpeg(b) {
  let o = 2,
    dpi = null,
    sof = null,
    jfif = false,
    exifDpi = null,
    icc = false;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) {
      o++;
      continue;
    }
    const m = b[o + 1];
    if (m === 0xff) {
      o++;
      continue;
    }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) {
      o += 2;
      continue;
    }
    if (m === 0xd9) break;
    const len = b.readUInt16BE(o + 2),
      seg = b.subarray(o + 4, o + 2 + len);
    if (m === 0xe0 && seg.toString("latin1", 0, 4) === "JFIF") {
      jfif = true;
      const u = seg[7],
        x = seg.readUInt16BE(8),
        y = seg.readUInt16BE(10);
      if (u === 1) dpi = [x, y];
      else if (u === 2) dpi = [x * 2.54, y * 2.54];
    }
    if (m === 0xe2 && seg.toString("latin1", 0, 11) === "ICC_PROFILE") icc = true;
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      sof = {
        bits: seg[0],
        h: seg.readUInt16BE(1),
        w: seg.readUInt16BE(3),
        comps: seg[5],
        progressive: [0xc2, 0xc6, 0xca, 0xce].includes(m),
      };
      break;
    }
    o += 2 + len;
  }
  if (!sof) throw new VErr("JPEG has no frame header (SOF): not a readable JPEG");
  return {
    format: "JPEG",
    width: sof.w,
    height: sof.h,
    bitsPerChannel: sof.bits,
    channels: sof.comps,
    colorMode: sof.comps === 1 ? "gray" : sof.comps === 3 ? "rgb" : "cmyk",
    bitsPerPixel: sof.bits * sof.comps,
    dpiX: dpi?.[0] ?? exifDpi,
    dpiY: dpi?.[1] ?? exifDpi,
    compression: "JPEG (lossy)",
    lossless: false,
    iccProfileEmbedded: icc,
    structureOk: true,
    structureProblem: jfif ? null : "no JFIF density: resolution unknown",
  };
}
function tiff(b) {
  const le = b.toString("latin1", 0, 2) === "II";
  if (!le && b.toString("latin1", 0, 2) !== "MM")
    throw new VErr("not a TIFF (bad byte-order mark)");
  const u16 = (o) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o)),
    u32 = (o) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
  if (u16(2) !== 42) throw new VErr("not a TIFF (magic number is not 42)");
  const ifd = u32(4);
  if (ifd + 2 > b.length) throw new VErr("TIFF directory offset is outside the file");
  const n = u16(ifd),
    tags = {};
  const SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8 };
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12;
    if (e + 12 > b.length) break;
    const tag = u16(e),
      type = u16(e + 2),
      cnt = u32(e + 4),
      size = (SZ[type] || 1) * cnt,
      off = size <= 4 ? e + 8 : u32(e + 8);
    const val = (idx) =>
      type === 3
        ? u16(off + idx * 2)
        : type === 4
          ? u32(off + idx * 4)
          : type === 5
            ? u32(off + idx * 8) / u32(off + idx * 8 + 4)
            : b[off + idx];
    if (off + size > b.length) {
      tags[tag] = null;
      continue;
    }
    tags[tag] =
      cnt > 1 && type !== 2 ? Array.from({ length: Math.min(cnt, 8) }, (_, q) => val(q)) : val(0);
  }
  const bps = Array.isArray(tags[258]) ? tags[258][0] : (tags[258] ?? 1),
    spp = tags[277] ?? 1,
    unit = tags[296] ?? 2,
    f = unit === 3 ? 2.54 : unit === 2 ? 1 : null,
    comp =
      {
        1: "none (uncompressed)",
        5: "LZW (lossless)",
        8: "deflate (lossless)",
        32946: "deflate (lossless)",
        32773: "PackBits (lossless)",
        7: "JPEG (lossy)",
        6: "old JPEG (lossy)",
      }[tags[259] ?? 1] || `code ${tags[259]}`,
    ph = { 0: "gray", 1: "gray", 2: "rgb", 3: "palette", 5: "cmyk" }[tags[262]] || "unknown";
  return {
    format: "TIFF",
    width: tags[256],
    height: tags[257],
    bitsPerChannel: bps,
    channels: spp,
    colorMode: ph,
    bitsPerPixel: bps * spp,
    dpiX: f && tags[282] ? tags[282] * f : null,
    dpiY: f && tags[283] ? tags[283] * f : null,
    compression: comp,
    lossless: !/lossy/.test(comp),
    iccProfileEmbedded: tags[34675] !== undefined,
    structureOk: !!(tags[256] && tags[257]),
    structureProblem: tags[256] && tags[257] ? null : "missing width/height tags",
  };
}
export function imageInfo(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b.length < 16) throw new VErr("file too small to be an image");
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return png(b);
  if (b[0] === 0xff && b[1] === 0xd8) return jpeg(b);
  if (["II", "MM"].includes(b.toString("latin1", 0, 2))) return tiff(b);
  throw new VErr("unrecognised file type: expected PNG, JPEG or TIFF");
}
