/** Dependency-free file sniffing and probing (no ffmpeg, no image library). Reads only headers/boxes, so it works on large files given their first and last bytes. */

export type Kind =
  | "png"
  | "jpeg"
  | "gif"
  | "webp"
  | "pdf"
  | "zip"
  | "wav"
  | "mp4"
  | "mp3"
  | "ogg"
  | "pe_exe"
  | "elf"
  | "macho"
  | "script"
  | "text"
  | "unknown";
const ascii = (b: Uint8Array, s: number, e: number) => String.fromCharCode(...b.subarray(s, e));
const u16be = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32be = (b: Uint8Array, o: number) =>
  ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u16le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32le = (b: Uint8Array, o: number) =>
  (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

export const MIME: Record<Kind, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  zip: "application/zip",
  wav: "audio/wav",
  mp4: "video/mp4",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  pe_exe: "application/x-msdownload",
  elf: "application/x-elf",
  macho: "application/x-mach-binary",
  script: "text/x-script",
  text: "text/plain",
  unknown: "application/octet-stream",
};

export function sniff(b: Uint8Array): Kind {
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 4) === "PNG") return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 6 && /^GIF8[79]a$/.test(ascii(b, 0, 6))) return "gif";
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return "webp";
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WAVE") return "wav";
  if (b.length >= 5 && ascii(b, 0, 5) === "%PDF-") return "pdf";
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05))
    return "zip";
  if (b.length >= 12 && ascii(b, 4, 8) === "ftyp") return "mp4";
  if (b.length >= 4 && ascii(b, 0, 4) === "OggS") return "ogg";
  if (b.length >= 3 && (ascii(b, 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)))
    return "mp3";
  if (b.length >= 2 && b[0] === 0x4d && b[1] === 0x5a) return "pe_exe";
  if (b.length >= 4 && b[0] === 0x7f && ascii(b, 1, 4) === "ELF") return "elf";
  if (
    b.length >= 4 &&
    (u32be(b, 0) === 0xfeedface ||
      u32be(b, 0) === 0xfeedfacf ||
      u32be(b, 0) === 0xcafebabe ||
      u32le(b, 0) === 0xfeedface ||
      u32le(b, 0) === 0xfeedfacf)
  )
    return "macho";
  const head = ascii(b, 0, Math.min(b.length, 200));
  if (/^#!\s*\/|^@echo\s+off/i.test(head)) return "script";
  let printable = 0;
  const n = Math.min(b.length, 512);
  for (let i = 0; i < n; i++)
    if (b[i] === 9 || b[i] === 10 || b[i] === 13 || (b[i] >= 32 && b[i] < 127) || b[i] >= 0xc2)
      printable++;
  return n > 0 && printable / n > 0.95 ? "text" : "unknown";
}

export interface ImageInfo {
  kind: "png" | "jpeg" | "gif";
  width: number;
  height: number;
  hasGps: boolean;
  hasExif: boolean;
  megapixels: number;
}
export function probeImage(b: Uint8Array): ImageInfo | null {
  const k = sniff(b);
  if (k === "png" && b.length >= 24) {
    const w = u32be(b, 16),
      h = u32be(b, 20);
    return {
      kind: "png",
      width: w,
      height: h,
      hasGps: false,
      hasExif: false,
      megapixels: (w * h) / 1e6,
    };
  }
  if (k === "gif" && b.length >= 10) {
    const w = u16le(b, 6),
      h = u16le(b, 8);
    return {
      kind: "gif",
      width: w,
      height: h,
      hasGps: false,
      hasExif: false,
      megapixels: (w * h) / 1e6,
    };
  }
  if (k === "jpeg") {
    let o = 2;
    let width = 0,
      height = 0,
      hasExif = false,
      hasGps = false;
    while (o + 4 < b.length) {
      if (b[o] !== 0xff) {
        o++;
        continue;
      }
      const m = b[o + 1];
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) {
        o += 2;
        continue;
      }
      if (m === 0xd9 || m === 0xda) break;
      const len = u16be(b, o + 2);
      if (len < 2) break;
      if (m === 0xe1 && ascii(b, o + 4, o + 8) === "Exif") {
        hasExif = true;
        hasGps = exifHasGps(b.subarray(o + 10, o + 2 + len));
      }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        height = u16be(b, o + 5);
        width = u16be(b, o + 7);
        break;
      }
      o += 2 + len;
    }
    return width
      ? { kind: "jpeg", width, height, hasGps, hasExif, megapixels: (width * height) / 1e6 }
      : null;
  }
  return null;
}
/** TIFF header inside EXIF: looks for tag 0x8825 (GPSInfo pointer) in IFD0. */
function exifHasGps(t: Uint8Array): boolean {
  if (t.length < 8) return false;
  const le = ascii(t, 0, 2) === "II";
  if (!le && ascii(t, 0, 2) !== "MM") return false;
  const r16 = (o: number) => (le ? u16le(t, o) : u16be(t, o));
  const r32 = (o: number) => (le ? u32le(t, o) : u32be(t, o));
  const ifd = r32(4);
  if (ifd + 2 > t.length) return false;
  const n = r16(ifd);
  for (let i = 0; i < n && ifd + 2 + i * 12 + 12 <= t.length; i++)
    if (r16(ifd + 2 + i * 12) === 0x8825) return true;
  return false;
}

export interface WavInfo {
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  durationSec: number;
}
export function probeWav(b: Uint8Array): WavInfo | null {
  if (sniff(b) !== "wav") return null;
  let o = 12;
  let ch = 0,
    sr = 0,
    bps = 0,
    dataLen = -1;
  while (o + 8 <= b.length) {
    const id = ascii(b, o, o + 4);
    const len = u32le(b, o + 4);
    if (id === "fmt ") {
      ch = u16le(b, o + 10);
      sr = u32le(b, o + 12);
      bps = u16le(b, o + 22);
    }
    if (id === "data") {
      dataLen = Math.min(len, b.length - (o + 8));
      break;
    }
    o += 8 + len + (len % 2);
  }
  if (!ch || !sr || !bps || dataLen < 0) return null;
  return {
    channels: ch,
    sampleRate: sr,
    bitsPerSample: bps,
    durationSec: dataLen / (sr * ch * (bps / 8)),
  };
}

export interface Mp4Info {
  durationSec: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  width: number | null;
  height: number | null;
  brand: string;
  fragmented: boolean;
}
export function probeMp4(b: Uint8Array): Mp4Info | null {
  if (sniff(b) !== "mp4") return null;
  const info: Mp4Info = {
    durationSec: null,
    hasVideo: false,
    hasAudio: false,
    width: null,
    height: null,
    brand: ascii(b, 8, 12),
    fragmented: false,
  };
  const walk = (s: number, e: number, depth: number) => {
    let o = s;
    while (o + 8 <= e) {
      let size = u32be(b, o);
      const type = ascii(b, o + 4, o + 8);
      let hdr = 8;
      if (size === 1 && o + 16 <= e) {
        size = u32be(b, o + 12);
        hdr = 16;
      }
      if (size === 0) size = e - o;
      if (size < hdr || o + size > e + 0) {
        if (o + size > e) size = e - o;
        if (size < hdr) break;
      }
      if (type === "mvhd") {
        const v = b[o + hdr];
        const ts = v === 1 ? u32be(b, o + hdr + 20) : u32be(b, o + hdr + 12);
        const dur = v === 1 ? u32be(b, o + hdr + 28) : u32be(b, o + hdr + 16);
        if (ts) info.durationSec = dur / ts;
      } else if (type === "hdlr") {
        const h = ascii(b, o + hdr + 8, o + hdr + 12);
        if (h === "vide") info.hasVideo = true;
        if (h === "soun") info.hasAudio = true;
      } else if (type === "tkhd") {
        const v = b[o + hdr];
        const base = o + hdr + (v === 1 ? 88 : 76);
        if (base + 8 <= e) {
          const w = u32be(b, base) / 65536,
            h = u32be(b, base + 4) / 65536;
          if (w && h) {
            info.width = Math.round(w);
            info.height = Math.round(h);
          }
        }
      } else if (type === "moof") info.fragmented = true;
      else if (["moov", "trak", "mdia"].includes(type) && depth < 5)
        walk(o + hdr, Math.min(o + size, e), depth + 1);
      o += size;
    }
  };
  walk(0, b.length, 0);
  return info;
}

export interface PdfInfo {
  pages: number;
  encrypted: boolean;
  hasJavascript: boolean;
  hasLaunch: boolean;
  hasOpenAction: boolean;
  hasEmbeddedFile: boolean;
  tagged: boolean;
  hasLang: boolean;
  hasTitle: boolean;
}
export function probePdf(b: Uint8Array): PdfInfo | null {
  if (sniff(b) !== "pdf") return null;
  const s = Buffer.from(b).toString("latin1");
  return {
    pages: (s.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length,
    encrypted: /\/Encrypt\b/.test(s),
    hasJavascript: /\/(JS|JavaScript)\b/.test(s),
    hasLaunch: /\/Launch\b/.test(s),
    hasOpenAction: /\/OpenAction\b/.test(s),
    hasEmbeddedFile: /\/EmbeddedFile\b/.test(s),
    tagged: /\/MarkInfo\s*<<[^>]*\/Marked\s+true/.test(s),
    hasLang: /\/Lang\s*\(/.test(s),
    hasTitle: /\/Title\s*\(/.test(s),
  };
}

export interface ZipInfo {
  entries: Array<{ name: string; compressed: number; uncompressed: number; encrypted: boolean }>;
  totalUncompressed: number;
  totalCompressed: number;
  ratio: number;
  hasMacros: boolean;
  hasExternalLinks: boolean;
  isOoxml: boolean;
  hasPathTraversal: boolean;
  nestedArchives: number;
}
export function probeZip(b: Uint8Array): ZipInfo | null {
  if (sniff(b) !== "zip") return null;
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--)
    if (u32le(b, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) return null;
  const count = u16le(b, eocd + 10);
  let o = u32le(b, eocd + 16);
  const entries: ZipInfo["entries"] = [];
  for (let i = 0; i < count && o + 46 <= b.length && u32le(b, o) === 0x02014b50; i++) {
    const flags = u16le(b, o + 8);
    const comp = u32le(b, o + 20),
      unc = u32le(b, o + 24),
      nl = u16le(b, o + 28),
      el = u16le(b, o + 30),
      cl = u16le(b, o + 32);
    entries.push({
      name: Buffer.from(b.subarray(o + 46, o + 46 + nl)).toString("utf8"),
      compressed: comp,
      uncompressed: unc,
      encrypted: !!(flags & 1),
    });
    o += 46 + nl + el + cl;
  }
  const tc = entries.reduce((n, e) => n + e.compressed, 0),
    tu = entries.reduce((n, e) => n + e.uncompressed, 0);
  const names = entries.map((e) => e.name.toLowerCase());
  return {
    entries,
    totalCompressed: tc,
    totalUncompressed: tu,
    ratio: tc ? tu / tc : 0,
    hasMacros: names.some((n) => n.endsWith("vbaproject.bin")),
    hasExternalLinks: names.some((n) => n.includes("externallinks/")),
    isOoxml: names.includes("[content_types].xml"),
    hasPathTraversal: names.some(
      (n) => n.includes("../") || n.startsWith("/") || /^[a-z]:/.test(n),
    ),
    nestedArchives: names.filter((n) => /\.(zip|jar|rar|7z|gz|tar)$/.test(n)).length,
  };
}
