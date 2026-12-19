import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { PAT, STOPP } from "../../core/lib/barcode.mjs";
export const code128 = (txt) => {
  const v = [104];
  for (const ch of txt) {
    const c = ch.charCodeAt(0);
    need(
      c >= 32 && c <= 126,
      `"${ch}" is not encodable in Code 128 subset B (printable ASCII only)`,
    );
    v.push(c - 32);
  }
  let sum = v[0];
  for (let k = 1; k < v.length; k++) sum += v[k] * k;
  const chk = sum % 103,
    all = [...v, chk];
  return { values: all, checksum: chk, bits: all.map((x) => PAT[x]).join("") + STOPP };
};
export default svc({
  id: "RM-204",
  lab: "RMLAB",
  untested:
    "the rendered Code 128 SVG was not scanned with a barcode reader or phone camera: no scanner or camera was available. Encoding, checksum and bit pattern are covered by node tests against known Code 128 values.",
  title:
    "Code 128 barcode generator for file & box labels: modulo-103 checksum, bar widths & printable SVG",
  summary:
    "Encodes a records-management reference (file, box or accession number) as a Code 128 subset-B barcode with the start code, the modulo-103 check character and stop pattern, outputs the symbol values and module bit string and renders a scalable SVG label with human-readable text and the quiet zones scanners need.",
  fields: [
    f("text", "text", "BOX-2026-00417"),
    f("moduleWidthPx", "number", 2),
    f("heightPx", "number", 70),
    f("label", "text", "Registry Store A / Shelf 12"),
  ],
  run(i) {
    need(
      i.text.length >= 1 &&
        i.text.length <= 40 &&
        i.moduleWidthPx >= 1 &&
        i.moduleWidthPx <= 6 &&
        i.heightPx >= 30 &&
        i.heightPx <= 200,
      "text 1-40 chars; module 1-6 px; height 30-200",
    );
    const e = code128(i.text),
      m = i.moduleWidthPx,
      q = 10 * m,
      w = e.bits.length * m + 2 * q;
    let x = q,
      bars = "";
    for (let k = 0; k < e.bits.length; ) {
      let j = k;
      while (j < e.bits.length && e.bits[j] === e.bits[k]) j++;
      if (e.bits[k] === "1")
        bars += `<rect x="${x}" y="8" width="${(j - k) * m}" height="${i.heightPx}" fill="#000"/>`;
      x += (j - k) * m;
      k = j;
    }
    const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
    return {
      symbolValues: e.values,
      startCode: "START-B (104)",
      checkCharacterValue: e.checksum,
      modules: e.bits.length,
      widthMm_at_0_33mm_module: Math.round(e.bits.length * 0.33 * 10) / 10,
      bitString: e.bits,
      quietZonePx: q,
      checksumWorking: `(104 + ${e.values
        .slice(1, -1)
        .map((v, k) => `${v}x${k + 1}`)
        .join(" + ")}) mod 103 = ${e.checksum}`,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${i.heightPx + 46}" width="100%" role="img" aria-label="Code 128 barcode ${esc(i.text)}"><rect width="${w}" height="${i.heightPx + 46}" fill="#fff"/>${bars}<text x="${w / 2}" y="${i.heightPx + 26}" text-anchor="middle" font-family="monospace" font-size="14" fill="#000">${esc(i.text)}</text><text x="${w / 2}" y="${i.heightPx + 42}" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#444">${esc(i.label)}</text></svg>`,
      advice:
        "Print at 300 dpi or higher, keep the quiet zone (10 modules) free of ink and test with the actual scanner. Subset B covers upper and lower case ASCII; use subset C for long digit strings to halve the width.",
    };
  },
});
