import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { hex2bytes } from "../../core/lib/crc.mjs";
const SIG = [
  ["PNG image", "89504e470d0a1a0a", ["png"]],
  ["JPEG image", "ffd8ff", ["jpg", "jpeg"]],
  ["PDF document", "25504446", ["pdf"]],
  [
    "ZIP archive (also docx/xlsx/pptx/jar/apk)",
    "504b0304",
    ["zip", "docx", "xlsx", "pptx", "jar", "apk"],
  ],
  ["GIF image", "47494638", ["gif"]],
  ["ELF executable (Linux)", "7f454c46", ["elf", "so", ""]],
  ["Windows executable (MZ)", "4d5a", ["exe", "dll", "sys"]],
  ["gzip compressed", "1f8b08", ["gz", "tgz"]],
  ["7-Zip archive", "377abcaf271c", ["7z"]],
  ["RAR archive", "526172211a07", ["rar"]],
  ["BMP image", "424d", ["bmp"]],
  ["SQLite database", "53514c69746520666f726d6174203300", ["db", "sqlite"]],
  ["OLE2 Office (doc/xls/ppt) ", "d0cf11e0a1b11ae1", ["doc", "xls", "ppt", "msi"]],
  ["MP3 with ID3 tag", "494433", ["mp3"]],
  ["WebAssembly", "0061736d", ["wasm"]],
];
export default svc({
  id: "ICTL-207",
  lab: "ICTL",
  title: "File-signature (magic number) identifier & hex dump with extension-mismatch warning",
  summary:
    "Identifies a file type from its first bytes using a table of well-known magic numbers rather than trusting the file name, prints a canonical offset/hex/ASCII dump, flags when the claimed extension disagrees with the content (a common sign of disguised malware or a corrupt download) and notes container formats that share a signature.",
  fields: [
    f("fileName", "text", "invoice.pdf"),
    f(
      "bytesHex",
      "text",
      "4d5a90000300000004000000ffff0000b800000000000000400000000000000000000000",
    ),
    f("limitBytes", "number", 64),
  ],
  run(i) {
    const b = hex2bytes(i.bytesHex);
    need(
      b.length >= 2 && b.length <= 4096 && i.limitBytes >= 16 && i.limitBytes <= 512,
      "2-4096 bytes of hex; dump limit 16-512",
    );
    const hx = Buffer.from(b).toString("hex"),
      hits = SIG.filter(([, s]) => hx.startsWith(s)).sort((x, y) => y[1].length - x[1].length),
      ext = (i.fileName.includes(".") ? i.fileName.split(".").pop() : "").toLowerCase(),
      top = hits[0],
      match = top ? top[2].includes(ext) : null;
    const lines = [];
    for (let k = 0; k < Math.min(b.length, i.limitBytes); k += 16) {
      const row = b.slice(k, k + 16);
      lines.push(
        `${k.toString(16).padStart(8, "0")}  ${[...row]
          .map((x) => x.toString(16).padStart(2, "0"))
          .join(" ")
          .padEnd(
            47,
          )}  |${[...row].map((x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : ".")).join("")}|`,
      );
    }
    return {
      bytesAnalysed: b.length,
      identified: top
        ? top[0]
        : "unknown (no signature in the table: could be plain text or an unlisted format)",
      signatureMatched: top ? top[1] : null,
      claimedExtension: ext || "(none)",
      extensionConsistent: match,
      verdict:
        top === undefined
          ? "cannot confirm type from content"
          : match
            ? "consistent: name and content agree"
            : `MISMATCH: named .${ext || "?"} but the content is ${top[0]}`,
      risk:
        top && !match && ["Windows executable (MZ)", "ELF executable (Linux)"].includes(top[0])
          ? "HIGH: an executable disguised as a document. Do not open; quarantine and scan."
          : top && !match
            ? "medium: wrong extension or corrupt download"
            : "low",
      containerNote:
        top && top[0].startsWith("ZIP")
          ? "Office documents and APK/JAR files are ZIP containers: inspect the inner structure to tell them apart."
          : null,
      hexdump: lines,
      note: "Magic numbers can be forged, so content sniffing is a first filter, not proof of safety. Validate uploads by type allow-list, size limit and malware scan, and store them outside the web root.",
    };
  },
});
