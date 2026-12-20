import { MIME, probePdf, probeZip, sniff, type Kind } from "./media";

export interface ScanFinding {
  id: string;
  severity: "info" | "warn" | "block";
  message: string;
}
export interface ScanResult {
  verdict: "clean" | "suspicious" | "infected";
  findings: ScanFinding[];
  detectedKind: Kind;
  detectedMime: string;
  engine: string;
}

const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
const EXT_KIND: Record<string, Kind[]> = {
  pdf: ["pdf"],
  png: ["png"],
  jpg: ["jpeg"],
  jpeg: ["jpeg"],
  gif: ["gif"],
  webp: ["webp"],
  wav: ["wav"],
  mp4: ["mp4"],
  m4v: ["mp4"],
  mov: ["mp4"],
  mp3: ["mp3"],
  ogg: ["ogg"],
  zip: ["zip"],
  docx: ["zip"],
  xlsx: ["zip"],
  pptx: ["zip"],
  txt: ["text"],
  csv: ["text"],
  md: ["text"],
  json: ["text"],
  xml: ["text"],
  doc: ["unknown"],
  xls: ["unknown"],
  ppt: ["unknown"],
};
const DANGEROUS_EXT =
  /\.(exe|dll|scr|bat|cmd|com|msi|ps1|vbs|js|jse|wsf|jar|sh|apk|lnk|hta|cpl|reg)$/i;

/**
 * Built-in content scanner (POE-SEC-015): signature (EICAR) plus structural checks that catch the common ways files are abused
 * in evidence uploads - executables renamed to documents, PDFs with launch actions or script, Office files with macros,
 * archives that expand absurdly (zip bombs) or write outside their folder. It is NOT an antivirus engine; a production
 * deployment should add a clamd scan through the same service (see `scanWithClamd`). `infected` blocks, `suspicious` quarantines for human review.
 */
export function scanBytes(bytes: Uint8Array, filename: string, declaredMime?: string): ScanResult {
  const f: ScanFinding[] = [];
  const kind = sniff(bytes);
  const ext = (filename.split(".").pop() ?? "").toLowerCase();
  const text = Buffer.from(bytes.subarray(0, Math.min(bytes.length, 2_000_000))).toString("latin1");
  if (text.includes(EICAR))
    f.push({
      id: "sig.eicar",
      severity: "block",
      message: "matches the EICAR antivirus test signature",
    });
  if (/[\u0000-\u001f]/.test(filename) || filename.includes("/") || filename.includes("\\"))
    f.push({
      id: "name.control",
      severity: "block",
      message: "file name contains control characters or path separators",
    });
  if (DANGEROUS_EXT.test(filename))
    f.push({
      id: "name.dangerous_ext",
      severity: "block",
      message: `'.${ext}' files are not accepted as evidence`,
    });
  if (/\.(pdf|docx?|xlsx?|pptx?|jpe?g|png|txt)\.[a-z0-9]{2,4}$/i.test(filename))
    f.push({
      id: "name.double_ext",
      severity: "warn",
      message: "double file extension (the real type may be hidden)",
    });
  if (["pe_exe", "elf", "macho"].includes(kind))
    f.push({
      id: "type.executable",
      severity: "block",
      message: "file content is an executable program",
    });
  if (kind === "script")
    f.push({ id: "type.script", severity: "block", message: "file content is a script" });
  const allowed = EXT_KIND[ext];
  if (allowed && !allowed.includes(kind) && !(ext === "txt" && kind === "unknown"))
    f.push({
      id: "type.mismatch",
      severity: kind === "unknown" ? "warn" : "block",
      message: `extension .${ext} does not match the content (${kind})`,
    });
  if (
    declaredMime &&
    MIME[kind] &&
    kind !== "unknown" &&
    kind !== "text" &&
    declaredMime.split(";")[0].trim() !== MIME[kind] &&
    !(kind === "zip" && /officedocument|zip/.test(declaredMime))
  )
    f.push({
      id: "type.declared_mismatch",
      severity: "warn",
      message: `declared type ${declaredMime} differs from detected ${MIME[kind]}`,
    });
  if (kind === "pdf") {
    const p = probePdf(bytes)!;
    if (p.hasLaunch)
      f.push({ id: "pdf.launch", severity: "block", message: "PDF can launch external programs" });
    if (p.hasJavascript)
      f.push({ id: "pdf.javascript", severity: "warn", message: "PDF contains script" });
    if (p.hasOpenAction)
      f.push({
        id: "pdf.open_action",
        severity: "warn",
        message: "PDF runs an action when opened",
      });
    if (p.hasEmbeddedFile)
      f.push({ id: "pdf.embedded", severity: "warn", message: "PDF carries embedded files" });
    if (p.encrypted)
      f.push({
        id: "pdf.encrypted",
        severity: "warn",
        message: "PDF is encrypted and cannot be inspected",
      });
  }
  if (kind === "zip") {
    const z = probeZip(bytes);
    if (!z)
      f.push({
        id: "zip.unreadable",
        severity: "warn",
        message: "archive directory is unreadable",
      });
    else {
      if (z.hasMacros)
        f.push({ id: "office.macros", severity: "block", message: "Office file contains macros" });
      if (z.hasExternalLinks)
        f.push({
          id: "office.external_links",
          severity: "warn",
          message: "spreadsheet links to external files",
        });
      if (z.hasPathTraversal)
        f.push({
          id: "zip.traversal",
          severity: "block",
          message: "archive has entries that write outside their folder",
        });
      if (
        z.totalUncompressed > 500 * 1024 * 1024 ||
        (z.ratio > 100 && z.totalUncompressed > 10 * 1024 * 1024)
      )
        f.push({
          id: "zip.bomb",
          severity: "block",
          message: `archive expands to ${(z.totalUncompressed / 1048576).toFixed(0)} MB (ratio ${z.ratio.toFixed(0)}:1)`,
        });
      if (z.entries.some((e) => e.encrypted))
        f.push({
          id: "zip.encrypted",
          severity: "warn",
          message: "archive has password-protected entries",
        });
      if (!z.isOoxml && z.nestedArchives > 0)
        f.push({ id: "zip.nested", severity: "warn", message: "archive contains other archives" });
      if (!z.isOoxml && z.entries.some((e) => DANGEROUS_EXT.test(e.name)))
        f.push({
          id: "zip.executable_inside",
          severity: "block",
          message: "archive contains executable or script files",
        });
    }
  }
  const verdict = f.some((x) => x.severity === "block")
    ? f.some((x) => x.id.startsWith("sig."))
      ? "infected"
      : "suspicious"
    : f.some((x) => x.severity === "warn")
      ? "suspicious"
      : "clean";
  return {
    verdict,
    findings: f,
    detectedKind: kind,
    detectedMime: MIME[kind],
    engine: "poe-builtin-1",
  };
}

/** clamd INSTREAM client (zINSTREAM protocol over TCP). The caller supplies `connect` so this stays testable without a daemon. */
export async function scanWithClamd(
  bytes: Uint8Array,
  connect: () => Promise<{
    write(b: Uint8Array): void;
    end(): void;
    onData(cb: (s: string) => void): void;
    onClose(cb: () => void): void;
    onError(cb: (e: Error) => void): void;
  }>,
  chunk = 64 * 1024,
): Promise<{ clean: boolean; signature?: string; raw: string }> {
  const s = await connect();
  return new Promise((ok, bad) => {
    let out = "";
    s.onData((d) => {
      out += d;
    });
    s.onError(bad);
    s.onClose(() => {
      const raw = out.replace(/\0/g, "").trim();
      const m = /stream:\s*(.+?)\s+FOUND$/.exec(raw);
      if (/ERROR/.test(raw) || !raw) return bad(new Error(raw || "clamd closed without answering"));
      ok({ clean: !m, signature: m?.[1], raw });
    });
    s.write(new Uint8Array(Buffer.from("zINSTREAM\0")));
    for (let o = 0; o < bytes.length; o += chunk) {
      const part = bytes.subarray(o, Math.min(o + chunk, bytes.length));
      const len = Buffer.alloc(4);
      len.writeUInt32BE(part.length);
      s.write(new Uint8Array(len));
      s.write(part);
    }
    s.write(new Uint8Array(4)); // zero-length chunk terminates the stream
  });
}
